import type { HandoffActor } from '../../../../schemas/handoff.schema'
import { recordEvent, type HandoffStore, type Row } from './handoffStore'

/**
 * Cancels runs that reserved a conversation but never started, and puts their
 * handoffs back to ready. Runs already executing are left to the runtime
 * phase, which owns interrupting a live turn. Runs inside the caller's
 * transaction.
 */
export function releaseReservedRuns(props: {
  store: HandoffStore
  initiativeId: string
  handoffId?: string
  actor: HandoffActor
  reason: string
  at: string
}): { released: number } {
  const { database } = props.store
  const runs = database
    .prepare(
      `SELECT id, handoff_id, revision FROM handoff_runs
       WHERE initiative_id = ? AND status = 'reserved' AND (? IS NULL OR handoff_id = ?)`,
    )
    .all(props.initiativeId, props.handoffId ?? null, props.handoffId ?? null) as Row[]
  runs.forEach((run) => {
    database
      .prepare(
        "UPDATE handoff_runs SET status = 'cancelled', completed_at = ?, failure = ? WHERE id = ?",
      )
      .run(props.at, props.reason, String(run.id))
    database
      .prepare(
        "UPDATE handoffs SET status = 'ready', updated_at = ? WHERE id = ? AND status = 'queued'",
      )
      .run(props.at, String(run.handoff_id))
    recordEvent({
      store: props.store,
      initiativeId: props.initiativeId,
      handoffId: String(run.handoff_id),
      runId: String(run.id),
      revision: Number(run.revision),
      type: 'dispatch_released',
      actor: props.actor,
      occurredAt: props.at,
      details: { reason: props.reason },
    })
  })
  return { released: runs.length }
}
