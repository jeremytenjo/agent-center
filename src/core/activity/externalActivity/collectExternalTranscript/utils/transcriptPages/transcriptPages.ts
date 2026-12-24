import { type ActivityBatch } from '../../../../activitySpool/spoolStore/spoolStore'
import type {
  ExternalActivityAdapter,
  HookDelivery,
  NativeIdentity,
} from '../../../adapterContract'
import { transcriptReader } from '../../../utils/readTranscript'
import { captureExternalBatch } from '../../../utils/externalCapture'
import { normalizeExternalRecords } from '../../../utils/normalizeExternalRecords'
import type {
  Observed,
  Previous,
  TranscriptLines,
  TranscriptProps,
} from '../../collectExternalTranscript'

/** Copies what a native record says about its session into the running identity. */
export function mergeNativeIdentity(props: {
  identity: NativeIdentity
  native: NativeIdentity
}): void {
  const { identity, native } = props
  if (native.id) identity.id = native.id
  if (native.startedAt) identity.startedAt ??= native.startedAt
  if (native.provider) identity.provider = native.provider
  if (native.model) identity.model = native.model
  if (native.client) identity.client ??= native.client
  if (native.title && (native.customTitle || !identity.customTitle)) {
    identity.title = native.title
    identity.customTitle = native.customTitle
  }
}

/** Normalizes one page of records and captures them with the page's checkpoint. */
export function capturePage(props: {
  transcript: TranscriptProps
  identity: NativeIdentity & { id: string }
  observed: Observed[]
  sourceKey: string
  processor: string
  cursor: string
  stored?: string
  truncated: boolean
  pendingTail: boolean
  continuing: boolean
}): { messages: number; pending: boolean; cursor: string } {
  const { identity, truncated } = props
  const { transcript } = props
  const normalized = normalizeExternalRecords({
    adapter: transcript.adapter,
    identity,
    checkout: transcript.checkout,
    permission: transcript.permission,
    records: props.observed,
    range: transcript.range,
  })
  const reason = truncated
    ? 'source-limit'
    : props.pendingTail
      ? 'source-incomplete'
      : transcript.range
        ? 'legacy-window'
        : undefined
  const batch: ActivityBatch = {
    origin: transcript.delivery ? 'live' : 'historical',
    events: normalized.events,
    messages: normalized.messages,
    sessions:
      normalized.events.length && identity.startedAt
        ? [
            {
              ...normalized.identity,
              id: normalized.sessionId,
              startedAt: identity.startedAt,
            },
          ]
        : undefined,
    coverage:
      normalized.events.length ||
      (identity.startedAt && !transcript.range && props.continuing)
        ? [
            {
              featureId: transcript.permission.featureId,
              conversationId: normalized.conversationId,
              sourceKey: props.sourceKey,
              sourceStatus: truncated ? 'truncated' : 'available',
              reason,
              observedStart:
                !transcript.range &&
                !truncated &&
                props.observed.some(
                  (item) => item.record.type === 'conversation_started',
                ),
              ...(identity.title ? { title: identity.title } : {}),
            },
          ]
        : undefined,
    checkpoint: {
      sourceKey: props.sourceKey,
      processor: props.processor,
      cursor: props.cursor,
      previousCursor: props.stored ?? null,
    },
  }
  const result = captureExternalBatch({
    destination: transcript.destination,
    batch,
    project: transcript.project,
  })
  return {
    messages: normalized.messages.length,
    pending: result.pending,
    cursor: props.cursor,
  }
}

/**
 * Parses one page of transcript lines into records, updating the session
 * identity as it goes. `rejected` means the transcript belongs to another,
 * excluded or internal session; `unpermitted` means it moved to a directory
 * this workspace may not read.
 */
export async function observeLines(props: {
  lines: TranscriptLines
  identity: NativeIdentity
  parse: NonNullable<ExternalActivityAdapter['parse']>
  internalSessionIds?: Set<string>
  delivery?: HookDelivery
  permitCwd: (request: { cwd: string }) => Promise<{ permitted: boolean }>
}): Promise<{
  outcome: 'observed' | 'rejected' | 'unpermitted'
  observed: Observed[]
  records: number
  malformed: number
  truncated: boolean
}> {
  const { identity } = props
  const result = {
    outcome: 'observed' as 'observed' | 'rejected' | 'unpermitted',
    observed: [] as Observed[],
    records: 0,
    malformed: 0,
    truncated: false,
  }
  for (const line of props.lines) {
    result.records += 1
    if (line.malformed) {
      result.malformed += 1
      result.truncated = true
      continue
    }
    const native = props.parse({ record: line.value })
    const nativeId = native.identity?.id
    if (
      native.identity?.excluded ||
      (nativeId && props.internalSessionIds?.has(nativeId)) ||
      (nativeId &&
        ((identity.id && identity.id !== nativeId) ||
          (props.delivery && nativeId !== props.delivery.sessionId)))
    )
      return { ...result, outcome: 'rejected' }
    if (native.identity?.cwd && identity.cwd !== native.identity.cwd) {
      if (!(await props.permitCwd({ cwd: native.identity.cwd })).permitted)
        return { ...result, outcome: 'unpermitted' }
      identity.cwd = native.identity.cwd
    }
    if (native.identity) mergeNativeIdentity({ identity, native: native.identity })
    if (native.truncated) result.truncated = true
    if (identity.id && identity.cwd)
      native.records?.forEach((record) => {
        identity.startedAt ??= record.at
        result.observed.push({ record, ordinal: line.ordinal, identity: { ...identity } })
      })
  }
  return result
}

/** Where to start reading: the checkpoint when the file still matches it, else the top. */
export async function startingScan(props: {
  previous: Previous
  open: Parameters<typeof transcriptReader>[0] & { fingerprint: string }
  compression: Parameters<typeof transcriptReader>[0]['compression']
  binding?: { cwd: string; identity?: NativeIdentity }
  requiresBinding?: boolean
  sessionId?: string
}): Promise<{
  reader: Awaited<ReturnType<typeof transcriptReader>>
  offset: number
  discarding: boolean
  truncated: boolean
  identity: NativeIdentity
}> {
  const { previous } = props
  const reader = await transcriptReader({
    handle: props.open.handle,
    size: props.open.size,
    compression: props.compression,
  })
  const resume =
    previous &&
    !previous.rejectedRoot &&
    previous.fingerprint === props.open.fingerprint &&
    reader.size >= previous.offset &&
    (await reader.boundary({ offset: previous.offset })).hash === previous.marker
      ? previous
      : undefined
  const identity: NativeIdentity = resume ? { ...resume.identity } : {}
  return {
    reader,
    offset: resume?.offset ?? 0,
    discarding: resume?.discarding ?? false,
    truncated: Boolean(
      previous?.truncated || (previous && !previous.rejectedRoot && !resume),
    ),
    identity:
      props.requiresBinding && props.binding
        ? {
            ...identity,
            ...props.binding.identity,
            cwd: props.binding.cwd,
            id: props.sessionId,
          }
        : identity,
  }
}

/** Whether a page ends the readable file, adding the hook's outcome record to the last page. */
export function finishPage(props: {
  page: { offset: number; discarding: boolean }
  offset: number
  size: number
  delivery?: HookDelivery
  identity: NativeIdentity
  observed: Observed[]
}): { lastPage: boolean; pendingTail: boolean } {
  const { page, identity } = props
  const partialTail = page.offset === props.offset && page.offset < props.size
  const lastPage = partialTail || page.offset === props.size
  const outcome = props.delivery?.outcome
  if (lastPage && outcome && identity.id && identity.cwd) {
    identity.startedAt ??= outcome.at
    props.observed.push({
      record: { ...outcome, id: `${outcome.id ?? 'hook'}-${page.offset}` },
      ordinal: page.offset,
      identity,
    })
  }
  return { lastPage, pendingTail: partialTail || page.discarding }
}
