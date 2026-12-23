import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'

import type { HandoffClarification } from '../../../../schemas/handoffClarification.schema'

import { now, openHandoffStore, readHandoffRow, recordEvent } from '../utils/handoffStore'
import { readClarificationRow } from './clarificationRecords'

/**
 * Settles an open clarification once the coordinator knows how it ended:
 * - resolved: the Manager's answer reached the implementation runtime;
 * - expired: the runtime question stopped waiting first (the user answered it
 *   in the implementation conversation, it timed out, or the turn moved on);
 * - failed: the answer could not be delivered, which needs the user.
 * A resolved or expired question returns its handoff to implementing.
 */
export async function settleClarification(props: {
  root: string
  clarificationId: string
  outcome: 'resolved' | 'expired' | 'failed'
  note?: string
}): Promise<{ clarification: HandoffClarification; changed: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { changed: boolean } => {
      const clarification = readClarificationRow({ store, ...props })
      if (
        props.outcome === 'resolved'
          ? clarification.status !== 'answered'
          : !['awaiting_manager', 'awaiting_user', 'answered'].includes(
              clarification.status,
            )
      )
        return { changed: false }
      store.database
        .prepare(
          'UPDATE handoff_clarifications SET status = ?, outcome_note = ?, updated_at = ?, resolved_at = ? WHERE id = ? AND status = ?',
        )
        .run(
          props.outcome,
          props.note ?? null,
          at,
          at,
          clarification.id,
          clarification.status,
        )
      const handoff = readHandoffRow({ store, handoffId: clarification.handoffId })
      if (props.outcome === 'failed') {
        const reason = `A clarification could not be delivered: ${props.note ?? 'unknown reason'}`
        store.database
          .prepare(
            'UPDATE handoffs SET attention_reason = ?, updated_at = ? WHERE id = ?',
          )
          .run(reason.slice(0, 1_000), at, handoff.id)
      } else if (handoff.status === 'clarification_required') {
        store.database
          .prepare(
            "UPDATE handoffs SET status = 'implementing', updated_at = ? WHERE id = ?",
          )
          .run(at, handoff.id)
      }
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type:
          props.outcome === 'resolved'
            ? 'clarification_resolved'
            : props.outcome === 'expired'
              ? 'clarification_expired'
              : 'clarification_failed',
        actor: { kind: 'system', reason: 'handoff coordinator' },
        occurredAt: at,
        revision: clarification.revision,
        details: {
          clarificationId: clarification.id,
          ...(props.note ? { note: props.note } : {}),
        },
      })
      return { changed: true }
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
    changed: result.changed,
  }
}
