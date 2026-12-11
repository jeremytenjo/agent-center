import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import type { HandoffActor } from '../../../../schemas/handoff.schema'
import { now, openHandoffStore, readHandoffRow, recordEvent } from '../utils/handoffStore'

const coordinator: HandoffActor = { kind: 'system', reason: 'handoff coordinator' }

/**
 * Records why a queued handoff is not starting yet (a busy shared checkout, a
 * conversation running another handoff, the concurrency limit), so the person
 * can see it. It writes only when the reason differs from the newest event on
 * the handoff, so a coordinator that keeps waiting does not grow the history
 * every cycle. Nothing here changes the handoff's state: waiting is not
 * attention, and the coordinator keeps retrying on its own.
 */
export async function noteHandoffWaiting(props: {
  root: string
  handoffId: string
  reason: string
}): Promise<{ recorded: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const { result } = runTransaction({
    database: store.database,
    run: () => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      if (handoff.status !== 'queued') return false
      const latest = store.database
        .prepare(
          'SELECT type, details_json FROM handoff_events WHERE handoff_id = ? ORDER BY sequence DESC LIMIT 1',
        )
        .get(handoff.id) as { type: string; details_json: string } | undefined
      if (
        latest?.type === 'dispatch_waiting' &&
        (JSON.parse(latest.details_json) as { reason?: unknown }).reason === props.reason
      )
        return false
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        type: 'dispatch_waiting',
        actor: coordinator,
        occurredAt: now(),
        revision: handoff.currentRevision,
        details: { reason: props.reason.slice(0, 1_000) },
      })
      return true
    },
  })
  return { recorded: Boolean(result) }
}

/**
 * Clears an attention flag the coordinator raised for a condition that has
 * since resolved on its own (for example, runtime ownership that became
 * certain again). Only the exact reason it raised is cleared, so a flag set
 * for anything else stays until the Manager dispatches again.
 */
export async function clearHandoffAttention(props: {
  root: string
  handoffId: string
  reason: string
}): Promise<{ cleared: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const { result } = runTransaction({
    database: store.database,
    run: () => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      if (handoff.attentionReason !== props.reason) return false
      const at = now()
      store.database
        .prepare(
          'UPDATE handoffs SET attention_reason = NULL, updated_at = ? WHERE id = ?',
        )
        .run(at, handoff.id)
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        type: 'attention_cleared',
        actor: coordinator,
        occurredAt: at,
        revision: handoff.currentRevision,
        details: { reason: props.reason },
      })
      return true
    },
  })
  return { cleared: Boolean(result) }
}
