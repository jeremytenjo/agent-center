import { realpath } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import {
  commitActivityCapture,
  stageActivity,
  type ActivityBatch,
} from '../../activitySpool/activitySpool'
import { readActivityCheckpoint } from '../../activityStorage/activityStorage'
import {
  activityKey,
  type ActivityProject,
  type ProjectLocation,
} from '../../projectActivity/projectActivity'
import type {
  ExternalActivityAdapter,
  HookDelivery,
  NativeIdentity,
  NativeRecord,
  TranscriptSource,
} from '../adapterContract'
import type {
  ExternalPermission,
  ExternalSettings,
} from '../externalConfig/externalConfig'
import {
  findExternalCheckout,
  withinDirectory,
} from '../externalProjects/externalProjects'
import {
  openTranscript,
  transcriptCursorSchema,
  transcriptReader,
} from '../utils/readTranscript'
import { normalizeExternalRecords } from '../utils/normalizeExternalRecords'

type Checkout = NonNullable<Awaited<ReturnType<typeof findExternalCheckout>>['location']>
type Preferences = ExternalSettings['integrations'][string]

async function captureBatch(props: {
  destination: ProjectLocation
  batch: ActivityBatch
  project?: ActivityProject
}) {
  try {
    if (
      commitActivityCapture({ location: props.destination, batch: props.batch }).captured
    )
      return { pending: false }
  } catch {
    // The existing independent spool protects capture when the primary is busy or unavailable.
  }
  const staged = stageActivity({
    location: props.destination,
    batch: props.batch,
    projectId: props.project?.projectId,
  })
  if (!staged.staged && !staged.ignored)
    throw new Error(
      'Activity intake is unavailable or full. Check ac activity status and retry reconciliation.',
    )
  return { pending: Boolean(staged.staged) }
}

type TranscriptResult = {
  status: 'processed' | 'unchanged' | 'unresolved' | 'missing'
  messages: number
  malformed: number
  records: number
  pending: boolean
  incomplete: boolean
}
const untouched = {
  messages: 0,
  malformed: 0,
  records: 0,
  pending: false,
  incomplete: false,
} as const

export async function collectExternalTranscript(props: {
  adapter: ExternalActivityAdapter
  source: TranscriptSource
  path: string
  checkout: Checkout
  gitCheckout: boolean
  destination: ProjectLocation
  project?: ActivityProject
  permission: ExternalPermission
  preferences: Preferences
  delivery?: HookDelivery
  range?: { since?: string; until?: string }
  deadline?: number
  checkpoints?: Map<string, string>
  internalSessionIds?: Set<string>
  checkoutCache: Map<string, Promise<Awaited<ReturnType<typeof findExternalCheckout>>>>
}): Promise<TranscriptResult> {
  const open = await openTranscript({ source: props.source, path: props.path })
  if (!open.handle) return { ...untouched, status: 'missing' }
  let priorCheckoutRoot: string | undefined
  const permitCwd = async (request: { cwd: string }) => {
    if (!isAbsolute(request.cwd) || request.cwd.length > 4096) return { permitted: false }
    const current = await realpath(request.cwd).catch(() => undefined)
    const rebased =
      !current &&
      priorCheckoutRoot &&
      withinDirectory({ directory: priorCheckoutRoot, path: request.cwd }).relativePath
    const canonical =
      current ??
      (rebased === undefined || rebased === false
        ? undefined
        : await realpath(resolve(props.checkout.root, rebased || '.')).catch(
            () => undefined,
          ))
    if (
      !canonical ||
      withinDirectory({ directory: props.checkout.root, path: canonical })
        .relativePath === undefined
    ) {
      return { permitted: false }
    }
    let lookup = props.checkoutCache.get(canonical)
    if (!lookup) {
      lookup = findExternalCheckout({
        cwd: canonical,
        explicit: canonical === props.checkout.root,
      })
      if (props.checkoutCache.size < 256) props.checkoutCache.set(canonical, lookup)
    }
    const { location } = await lookup
    return {
      permitted: location
        ? location.checkoutWitness === props.checkout.checkoutWitness
        : !props.gitCheckout,
    }
  }
  try {
    const nativePathId = props.adapter.sourceSessionId?.({ path: props.path }).id
    const bound = nativePathId
      ? props.preferences.sessions?.[activityKey({ parts: [nativePathId] })]
      : undefined
    const sourceKey = activityKey({
      parts: [
        props.checkout.checkoutWitness ?? '',
        open.path,
        props.range?.since ?? '',
        props.range?.until ?? '',
        bound?.cwd ?? '',
      ],
    })
    const processor = `external:${props.adapter.id}:v${props.adapter.version}`
    let stored: string | undefined
    if (props.checkpoints) stored = props.checkpoints.get(sourceKey)
    else if (props.project) {
      try {
        stored = readActivityCheckpoint({
          project: props.project,
          sourceKey,
          processor,
        }).cursor
      } catch (error) {
        if (!props.delivery) throw error
      }
    }
    const parsed = stored
      ? transcriptCursorSchema.safeParse(JSON.parse(stored))
      : undefined
    const previous = parsed?.success ? parsed.data : undefined
    if (
      previous?.rejectedRoot === props.checkout.root &&
      previous.stamp === open.stamp &&
      !props.delivery
    ) {
      return { ...untouched, status: 'unresolved' }
    }
    if (
      previous &&
      !previous.rejectedRoot &&
      previous.stamp === open.stamp &&
      (!props.delivery || !props.delivery.outcome)
    ) {
      return {
        ...untouched,
        status: 'unchanged',
        incomplete: previous.truncated || Boolean(previous.partialTail),
      }
    }
    priorCheckoutRoot = previous?.checkoutRoot
    let records = 0
    let malformed = 0
    const unresolved = async () => {
      // A rejected checkpoint stores a file fingerprint and the authorized
      // checkout root. It contains no information extracted from the transcript.
      if (props.project && !props.delivery && !previous?.path) {
        await captureBatch({
          destination: props.destination,
          project: props.project,
          batch: {
            events: [],
            origin: 'historical',
            checkpoint: {
              sourceKey,
              processor,
              previousCursor: stored ?? null,
              cursor: JSON.stringify({
                stamp: open.stamp,
                fingerprint: open.fingerprint,
                marker: '',
                offset: 0,
                discarding: false,
                truncated: false,
                identity: {},
                rejectedRoot: props.checkout.root,
              }),
            },
          },
        })
      }
      return { ...untouched, status: 'unresolved' as const, records, malformed }
    }
    if (
      props.adapter.requiresBinding &&
      !props.delivery &&
      !bound &&
      !previous?.identity.cwd
    ) {
      return unresolved()
    }
    const reader = await transcriptReader({
      handle: open.handle,
      size: open.size,
      compression: props.source.compression,
    })
    const resume =
      previous &&
      !previous.rejectedRoot &&
      previous.fingerprint === open.fingerprint &&
      reader.size >= previous.offset &&
      (await reader.boundary({ offset: previous.offset })).hash === previous.marker
    let offset = resume ? previous.offset : 0
    let discarding = resume ? previous.discarding : false
    let truncated = Boolean(
      previous?.truncated || (previous && !previous.rejectedRoot && !resume),
    )
    let identity: NativeIdentity = resume ? { ...previous.identity } : {}
    const binding =
      props.delivery ??
      (bound ? { cwd: bound.cwd, identity: { client: bound.client } } : undefined)
    if (props.adapter.requiresBinding && binding) {
      identity = {
        ...identity,
        ...binding.identity,
        cwd: binding.cwd,
        id: props.delivery?.sessionId ?? nativePathId,
      }
    }
    const { parse } = props.adapter
    if (!parse) return { ...untouched, status: 'unresolved' }
    let messages = 0
    let pending = false
    let workRemaining = false
    let pendingTail = false
    while (true) {
      if (props.deadline && Date.now() > props.deadline) {
        workRemaining = true
        break
      }
      const page = await reader.page({ offset, discarding })
      const observed: {
        record: NativeRecord
        ordinal: number
        identity: NativeIdentity
      }[] = []
      if (page.offset !== offset) {
        for (const line of page.lines) {
          records += 1
          if (line.malformed) {
            malformed += 1
            truncated = true
            continue
          }
          const native = parse({ record: line.value })
          if (
            native.identity?.excluded ||
            (native.identity?.id && props.internalSessionIds?.has(native.identity.id))
          ) {
            return unresolved()
          }
          if (
            native.identity?.id &&
            ((identity.id && identity.id !== native.identity.id) ||
              (props.delivery && native.identity.id !== props.delivery.sessionId))
          )
            return unresolved()
          if (native.identity?.cwd && identity.cwd !== native.identity.cwd) {
            if (!(await permitCwd({ cwd: native.identity.cwd })).permitted)
              return { ...untouched, status: 'unresolved' }
            identity.cwd = native.identity.cwd
          }
          if (native.identity) {
            if (native.identity.id) identity.id = native.identity.id
            if (native.identity.startedAt)
              identity.startedAt ??= native.identity.startedAt
            if (native.identity.provider) identity.provider = native.identity.provider
            if (native.identity.model) identity.model = native.identity.model
            if (native.identity.client) identity.client ??= native.identity.client
          }
          if (native.truncated) truncated = true
          if (identity.id && identity.cwd)
            native.records?.forEach((record) => {
              identity.startedAt ??= record.at
              observed.push({ record, ordinal: line.ordinal, identity: { ...identity } })
            })
        }
      }
      const partialTail = page.offset === offset && page.offset < reader.size
      const lastPage = partialTail || page.offset === reader.size
      pendingTail = partialTail || page.discarding
      if (lastPage && props.delivery?.outcome && identity.id && identity.cwd) {
        identity.startedAt ??= props.delivery.outcome.at
        observed.push({
          record: {
            ...props.delivery.outcome,
            id: `${props.delivery.outcome.id ?? 'hook'}-${page.offset}`,
          },
          ordinal: page.offset,
          identity,
        })
      }
      if (
        !identity.id ||
        !identity.cwd ||
        !(await permitCwd({ cwd: identity.cwd })).permitted
      ) {
        if (lastPage || page.offset >= 2 * 1024 * 1024) return unresolved()
        offset = page.offset
        discarding = page.discarding
        continue
      }
      const normalized = normalizeExternalRecords({
        adapter: props.adapter,
        identity: { ...identity, id: identity.id },
        checkout: props.checkout,
        permission: props.permission,
        records: observed,
        range: props.range,
      })
      const cursor = JSON.stringify({
        stamp: lastPage ? open.stamp : '',
        fingerprint: open.fingerprint,
        marker: (await reader.boundary({ offset: page.offset })).hash,
        offset: page.offset,
        discarding: page.discarding,
        truncated,
        identity,
        path: open.path,
        workspace: props.checkout.checkoutWitness,
        checkoutRoot: props.checkout.root,
        partialTail: pendingTail,
      })
      const batch: ActivityBatch = {
        origin: props.delivery ? 'live' : 'historical',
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
          (identity.startedAt && !props.range && (previous?.path || messages > 0))
            ? [
                {
                  featureId: props.permission.featureId,
                  conversationId: normalized.conversationId,
                  sourceKey,
                  sourceStatus: truncated ? 'truncated' : 'available',
                  reason: truncated
                    ? 'source-limit'
                    : pendingTail
                      ? 'source-incomplete'
                      : props.range
                        ? 'legacy-window'
                        : undefined,
                  observedStart:
                    !props.range &&
                    !truncated &&
                    observed.some((item) => item.record.type === 'conversation_started'),
                },
              ]
            : undefined,
        checkpoint: { sourceKey, processor, cursor, previousCursor: stored ?? null },
      }
      const result = await captureBatch({
        destination: props.destination,
        batch,
        project: props.project,
      })
      messages += normalized.messages.length
      pending ||= result.pending
      stored = cursor
      offset = page.offset
      discarding = page.discarding
      if (lastPage) break
    }
    return {
      status: 'processed',
      messages,
      malformed,
      records,
      pending,
      incomplete: truncated || workRemaining || pendingTail,
    }
  } finally {
    await open.handle.close()
  }
}
