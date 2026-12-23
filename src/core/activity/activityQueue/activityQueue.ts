import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { stageActivity, checkpointActivitySpool } from '../activitySpool/activitySpool'
import {
  drainActivitySpool,
  commitActivityCapture,
} from '../activitySpool/drainActivitySpool/drainActivitySpool'
import { type ActivityBatch } from '../activitySpool/spoolStore/spoolStore'
import type { ConversationScope } from '../conversationContext/conversationContext'
import {
  inspectActivityLocation,
  resolveActivityProject,
} from '../projectActivity/projectActivity'

const writes = new Map<string, Set<Promise<boolean>>>()
const retries = new Map<string, ReturnType<typeof setTimeout>>()
const draining = new Map<string, Promise<void>>()
const failuresReported = new Map<string, number>()

export function reportActivityFailure(props: { reason?: string } = {}): void {
  const reason = props.reason ?? 'reconciliation-failed'
  const now = Date.now()
  if (now - (failuresReported.get(reason) ?? 0) < 30_000) return
  failuresReported.set(reason, now)
  console.warn(
    `[development activity] ${reason}. Run ac activity status for intake diagnostics.`,
  )
}

export function flushActivityQueue(props: { root: string }): { flushed: Promise<void> } {
  const active = draining.get(props.root)
  if (active) return { flushed: active }
  const flushed = (async () => {
    await Promise.allSettled(writes.get(props.root) ?? [])
    try {
      const { location } = await inspectActivityLocation(props)
      const result = drainActivitySpool({ location })
      if (result.reason) reportActivityFailure({ reason: result.reason })
      if (result.pending) schedule({ root: props.root, delay: result.reason ? 5000 : 50 })
    } catch (error) {
      if ((error as { code?: string }).code === 'E_REPOSITORY_BOUNDARY') return
      reportActivityFailure({ reason: 'intake-retry' })
      schedule({ root: props.root, delay: 5000 })
    }
  })().finally(() => draining.delete(props.root))
  draining.set(props.root, flushed)
  return { flushed }
}

function schedule(props: { root: string; delay: number }): void {
  if (retries.has(props.root)) return
  const timer = setTimeout(() => {
    retries.delete(props.root)
    void flushActivityQueue({ root: props.root }).flushed
  }, props.delay)
  if (props.delay > 0) timer.unref()
  retries.set(props.root, timer)
}

export function queueActivity(props: {
  root: string
  projectBatch: () => ActivityBatch
}): { captured: Promise<boolean> } {
  const pending = writes.get(props.root) ?? new Set<Promise<boolean>>()
  if (pending.size >= 256) {
    reportActivityFailure({ reason: 'intake-overloaded' })
    return { captured: Promise.resolve(false) }
  }
  const captured = (async () => {
    try {
      const batch = props.projectBatch()
      if (
        !batch.events.length &&
        !batch.sessions?.length &&
        !batch.messages?.length &&
        !batch.coverage?.length &&
        !batch.gitEvidence?.length
      )
        return true
      const { location } = await inspectActivityLocation({ root: props.root })
      try {
        const result = stageActivity({ location, batch })
        if (result.ignored) return true
        if (result.staged) {
          schedule({ root: props.root, delay: 0 })
          return true
        }
      } catch {
        // An independent primary database can still protect this batch when
        // staging hits quota, permissions, or another local storage failure.
      }
      return commitActivityCapture({ location, batch }).captured
    } catch {
      reportActivityFailure({ reason: 'intake-unavailable' })
      return false
    }
  })()
  pending.add(captured)
  writes.set(props.root, pending)
  void captured.finally(() => {
    pending.delete(captured)
    if (!pending.size) writes.delete(props.root)
  })
  return { captured }
}

export async function permanentlyDeleteActivityContext(
  props: { root: string } & ConversationScope,
): Promise<void> {
  await flushActivityQueue({ root: props.root }).flushed
  const [{ project }, { location }] = await Promise.all([
    resolveActivityProject({ root: props.root }),
    inspectActivityLocation({ root: props.root }),
  ])
  const deletion = { conversationId: props.conversationId, featureId: props.featureId }
  if (!stageActivity({ location, deletion, projectId: project.projectId }).staged)
    throw new Error(
      'The private activity intake is full. Restore activity storage before retrying deletion.',
    )
  const { database } = getDatabase({ repositoryRoot: location.root })
  const timer = retries.get(props.root)
  if (timer) clearTimeout(timer)
  retries.delete(props.root)
  await flushActivityQueue({ root: props.root }).flushed
  const purged = database
    .prepare(`
    SELECT 1 FROM activity_conversation_deletions WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?
  `)
    .get(project.projectId, props.featureId ?? '', props.conversationId)
  if (!purged)
    throw new Error(
      'Preserved conversation data is pending deletion. Retry when activity storage is available.',
    )
  database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
  checkpointActivitySpool({ root: props.root })
}
