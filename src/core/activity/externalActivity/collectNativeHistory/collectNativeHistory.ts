import { listActivityCheckpoints } from '../../activityStorage/activityStorage'
import {
  activityKey,
  type ActivityProject,
  type ProjectLocation,
} from '../../projectActivity/projectActivity'
import type { ExternalActivityAdapter, NativeHistorySource } from '../adapterContract'
import type { ExternalPermission } from '../externalConfig/externalConfig'
import type { findExternalCheckout } from '../externalProjects/externalProjects'
import { captureExternalBatch, permitExternalCwd } from '../utils/externalCapture'
import { normalizeExternalRecords } from '../utils/normalizeExternalRecords'

export async function collectNativeHistory(props: {
  source: NativeHistorySource
  adapter: ExternalActivityAdapter
  checkout: ProjectLocation
  gitCheckout: boolean
  checkoutCache: Map<string, Promise<Awaited<ReturnType<typeof findExternalCheckout>>>>
  destination: ProjectLocation
  project: ActivityProject
  permission: ExternalPermission
  range?: { since?: string; until?: string }
  internalSessionIds?: Set<string>
}) {
  const report = {
    processed: 0,
    unchanged: 0,
    unresolved: 0,
    incomplete: 0,
    malformed: 0,
    records: 0,
    messages: 0,
    pending: false,
    capped: false,
    issues: {} as Record<string, number>,
  }
  const { history, issue } = await props.source.open({
    checkoutRoot: props.checkout.root,
  })
  if (issue) report.issues[issue] = 1
  if (!history) return { report, failed: Number(Boolean(issue)) }
  const processor = `external:${props.adapter.id}:${props.source.id}:v${props.source.version}`
  try {
    report.capped = Boolean(history.capped)
    const { checkpoints } = listActivityCheckpoints({ project: props.project, processor })
    for (const session of history.sessions) {
      if (session.identity.excluded || props.internalSessionIds?.has(session.identity.id))
        continue
      const { permitted } = await permitExternalCwd({
        cwd: session.identity.cwd,
        checkout: props.checkout,
        checkoutCache: props.checkoutCache,
        gitCheckout: props.gitCheckout,
      })
      if (!permitted) {
        report.unresolved += 1
        continue
      }
      const sourceKey = activityKey({
        parts: [
          props.checkout.checkoutWitness ?? '',
          props.source.path ?? '',
          session.key,
          props.range?.since ?? '',
          props.range?.until ?? '',
        ],
      })
      let cursor = checkpoints.get(sourceKey)
      let processed = false
      const pageLimit = 64
      for (let pageIndex = 0; pageIndex < pageLimit; pageIndex += 1) {
        const { page } = await session.read({ cursor })
        if (!page) break
        if (page.cursor === cursor)
          throw new Error('Native history source cursor did not advance.')
        const identity = {
          ...session.identity,
          provider: page.identity?.provider ?? session.identity.provider,
          model: page.identity?.model ?? session.identity.model,
          client: page.identity?.client ?? session.identity.client,
        }
        const normalized = normalizeExternalRecords({
          adapter: props.adapter,
          identity,
          checkout: props.checkout,
          permission: props.permission,
          records: page.records.map((entry) => ({
            ...entry,
            identity: entry.identity ?? identity,
          })),
          range: props.range,
        })
        const { pending } = captureExternalBatch({
          destination: props.destination,
          project: props.project,
          batch: {
            origin: 'historical',
            events: normalized.events,
            messages: normalized.messages,
            sessions: normalized.events.length
              ? [
                  {
                    ...normalized.identity,
                    id: normalized.sessionId,
                    startedAt: identity.startedAt,
                  },
                ]
              : undefined,
            coverage:
              normalized.events.length || (page.incomplete && !props.range)
                ? [
                    {
                      featureId: props.permission.featureId,
                      conversationId: normalized.conversationId,
                      sourceKey,
                      sourceStatus: page.incomplete ? 'truncated' : 'available',
                      reason: page.incomplete
                        ? 'source-incomplete'
                        : props.range
                          ? 'legacy-window'
                          : undefined,
                      observedStart: !props.range && page.observedStart,
                      ...(identity.title ? { title: identity.title.slice(0, 120) } : {}),
                    },
                  ]
                : undefined,
            checkpoint: {
              sourceKey,
              processor,
              previousCursor: cursor ?? null,
              cursor: page.cursor,
            },
          },
        })
        cursor = page.cursor
        processed = true
        report.pending ||= pending
        report.records += page.read
        report.malformed += page.malformed ?? 0
        report.messages += normalized.messages.length
        if (page.reason)
          report.issues[page.reason] = (report.issues[page.reason] ?? 0) + 1
        if (page.incomplete && page.done) report.incomplete += 1
        if (page.done) break
        if (pageIndex === pageLimit - 1) {
          report.capped = true
          report.incomplete += 1
        }
      }
      if (processed) report.processed += 1
      else report.unchanged += 1
    }
  } finally {
    history.close()
  }
  return { report, failed: Number(Boolean(issue)) }
}
