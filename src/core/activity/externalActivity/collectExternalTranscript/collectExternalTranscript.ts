import {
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
import type { findExternalCheckout } from '../externalProjects/externalProjects'
import {
  openTranscript,
  transcriptReader,
  type TranscriptCursor,
} from '../utils/readTranscript'
import { permitExternalCwd } from '../utils/externalCapture'
import {
  cachedResult,
  recordRejection,
  transcriptCheckpoint,
} from './utils/transcriptCheckpoint/transcriptCheckpoint'
import {
  capturePage,
  finishPage,
  observeLines,
  startingScan,
} from './utils/transcriptPages/transcriptPages'

type Checkout = NonNullable<Awaited<ReturnType<typeof findExternalCheckout>>['location']>
type Preferences = ExternalSettings['integrations'][string]
export type Observed = { record: NativeRecord; ordinal: number; identity: NativeIdentity }
export type TranscriptLines = Awaited<
  ReturnType<Awaited<ReturnType<typeof transcriptReader>>['page']>
>['lines']

export type TranscriptResult = {
  status: 'processed' | 'unchanged' | 'unresolved' | 'missing'
  messages: number
  malformed: number
  records: number
  pending: boolean
  incomplete: boolean
}
export const untouched = {
  messages: 0,
  malformed: 0,
  records: 0,
  pending: false,
  incomplete: false,
} as const

export type TranscriptProps = {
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
}

export async function collectExternalTranscript(
  props: TranscriptProps,
): Promise<TranscriptResult> {
  const open = await openTranscript({ source: props.source, path: props.path })
  if (!open.handle) return { ...untouched, status: 'missing' }
  let priorCheckoutRoot: string | undefined
  const permitCwd = (request: { cwd: string }) =>
    permitExternalCwd({
      cwd: request.cwd,
      checkout: props.checkout,
      gitCheckout: props.gitCheckout,
      checkoutCache: props.checkoutCache,
      priorCheckoutRoot,
    })
  try {
    const checkpoint = transcriptCheckpoint({ transcript: props, openPath: open.path })
    const { nativePathId, bound, sourceKey, processor, previous } = checkpoint
    let { stored } = checkpoint
    const cached = cachedResult({
      previous,
      stamp: open.stamp,
      root: props.checkout.root,
      delivery: props.delivery,
    }).result
    if (cached) return cached
    priorCheckoutRoot = previous?.checkoutRoot
    let records = 0
    let malformed = 0
    const unresolved = async () => {
      if (props.project && !props.delivery && !previous?.path)
        recordRejection({ transcript: props, sourceKey, processor, stored, open })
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
    const start = await startingScan({
      previous,
      open: { ...open, handle: open.handle },
      compression: props.source.compression,
      binding:
        props.delivery ??
        (bound ? { cwd: bound.cwd, identity: { client: bound.client } } : undefined),
      requiresBinding: props.adapter.requiresBinding,
      sessionId: props.delivery?.sessionId ?? nativePathId,
    })
    let { offset, discarding, truncated } = start
    const { identity, reader } = start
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
      const observed: Observed[] = []
      if (page.offset !== offset) {
        const lines = await observeLines({
          lines: page.lines,
          identity,
          parse,
          internalSessionIds: props.internalSessionIds,
          delivery: props.delivery,
          permitCwd,
        })
        records += lines.records
        malformed += lines.malformed
        truncated ||= lines.truncated
        if (lines.outcome === 'rejected') return unresolved()
        if (lines.outcome === 'unpermitted') return { ...untouched, status: 'unresolved' }
        observed.push(...lines.observed)
      }
      const { lastPage, pendingTail: tail } = finishPage({
        page,
        offset,
        size: reader.size,
        delivery: props.delivery,
        identity,
        observed,
      })
      pendingTail = tail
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
      const captured = capturePage({
        transcript: props,
        identity: { ...identity, id: identity.id },
        observed,
        sourceKey,
        processor,
        cursor: JSON.stringify({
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
        }),
        stored,
        truncated,
        pendingTail,
        continuing: Boolean(previous?.path || messages > 0),
      })
      messages += captured.messages
      pending ||= captured.pending
      stored = captured.cursor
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

export type Previous = TranscriptCursor | undefined
