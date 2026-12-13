import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import { now, openHandoffStore, type HandoffStore, type Row } from '../utils/handoffStore'

/**
 * Bounded runtime activity snapshot for a handoff run. Conversation files only
 * keep final messages, file diffs, and attachments; tool calls, terminal output,
 * agent plans, and reasoning summaries live in supervisor memory during a turn.
 * Storing a bounded snapshot per run preserves historical execution inspection
 * across subsequent runs and restarts, and is purged when the underlying
 * conversation is permanently deleted.
 */
export type HandoffRunSnapshot = {
  activities: Record<string, unknown>[]
  runtimeError: string | null
  capturedAt: string
  truncated: boolean
}

const MAX_ITEMS = 200
const MAX_FIELD_CHARS = 8_000

const clipString = (value: string): { text: string; clipped: boolean } =>
  value.length > MAX_FIELD_CHARS
    ? { text: `${value.slice(0, MAX_FIELD_CHARS)}\n… [truncated]`, clipped: true }
    : { text: value, clipped: false }

function sanitizeActivityItem(item: Record<string, unknown>): {
  item: Record<string, unknown>
  clipped: boolean
} {
  let clipped = false
  const next: Record<string, unknown> = {}
  Object.entries(item).forEach(([key, value]) => {
    if (typeof value === 'string') {
      const result = clipString(value)
      if (result.clipped) clipped = true
      next[key] = result.text
      return
    }
    if (Array.isArray(value)) {
      next[key] = value.slice(0, 100).map((entry) => {
        if (typeof entry === 'string') {
          const result = clipString(entry)
          if (result.clipped) clipped = true
          return result.text
        }
        return entry
      })
      if (value.length > 100) clipped = true
      return
    }
    next[key] = value
  })
  return { item: next, clipped }
}

/** Saves or replaces the bounded activity snapshot for one run. */
export async function saveHandoffRunSnapshot(props: {
  root: string
  runId: string
  conversationId: string
  activities: Record<string, unknown>[]
  runtimeError?: string | null
}): Promise<{ snapshot: HandoffRunSnapshot }> {
  const { store } = await openHandoffStore({ root: props.root })
  const capturedAt = now()
  let truncated = props.activities.length > MAX_ITEMS
  const bounded = props.activities.slice(-MAX_ITEMS).map((entry) => {
    const clean = sanitizeActivityItem(entry)
    if (clean.clipped) truncated = true
    return clean.item
  })
  const snapshot: HandoffRunSnapshot = {
    activities: bounded,
    runtimeError: props.runtimeError ? clipString(props.runtimeError).text : null,
    capturedAt,
    truncated,
  }
  // The coordinator captures on every cycle of a live run; an unchanged
  // capture keeps the stored row (and its time) instead of rewriting it.
  runTransaction({
    database: store.database,
    run: () => {
      store.database
        .prepare(
          `INSERT INTO handoff_run_snapshots (run_id, project_id, conversation_id, snapshot_json, captured_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(run_id) DO UPDATE SET snapshot_json = excluded.snapshot_json, captured_at = excluded.captured_at
           WHERE json_remove(handoff_run_snapshots.snapshot_json, '$.capturedAt') IS NOT json_remove(excluded.snapshot_json, '$.capturedAt')`,
        )
        .run(
          props.runId,
          store.projectId,
          props.conversationId,
          JSON.stringify(snapshot),
          capturedAt,
        )
    },
  })
  return { snapshot }
}

export function readHandoffRunSnapshot(props: { store: HandoffStore; runId: string }): {
  snapshot: HandoffRunSnapshot | null
} {
  const row = props.store.database
    .prepare(
      'SELECT snapshot_json FROM handoff_run_snapshots WHERE run_id = ? AND project_id = ?',
    )
    .get(props.runId, props.store.projectId) as Row | undefined
  if (!row?.snapshot_json) return { snapshot: null }
  try {
    return { snapshot: JSON.parse(String(row.snapshot_json)) as HandoffRunSnapshot }
  } catch {
    return { snapshot: null }
  }
}

/** Purges all cached activity snapshots for a permanently deleted conversation. */
export function purgeConversationRunSnapshots(props: {
  store: HandoffStore
  conversationId: string
}): { deleted: number } {
  const info = props.store.database
    .prepare(
      'DELETE FROM handoff_run_snapshots WHERE project_id = ? AND conversation_id = ?',
    )
    .run(props.store.projectId, props.conversationId)
  return { deleted: Number(info.changes ?? 0) }
}
