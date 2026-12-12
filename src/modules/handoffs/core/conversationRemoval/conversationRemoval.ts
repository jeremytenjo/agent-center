import { cancelRunClarifications } from '../handoffClarifications/clarificationRecords'
import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import type { HandoffActor } from '../../../../schemas/handoff.schema'
import { assertInitiativeTransition } from '../handoffLifecycle/handoffLifecycle'
import {
  now,
  openHandoffStore,
  recordEvent,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'
import { releaseReservedRuns } from '../utils/releaseReservedRuns'
import { purgeConversationRunSnapshots } from '../handoffRunSnapshots/handoffRunSnapshots'

/**
 * What happens to coordination records when a conversation stops being
 * usable. Nothing here deletes a record, a conversation, a worktree, or a
 * branch: history stays so earlier work can be explained.
 */

const pausable = ['authorized', 'active', 'awaiting_decision']

/**
 * An archived or deleted Manager cannot keep coordinating: each of its
 * executable initiatives is paused, so nothing new starts or retries, and
 * reservations that never started are given back. Resuming needs a human
 * through the trusted host, and an archived or deleted Manager cannot be
 * resumed until it is usable again.
 */
export async function suspendManagerInitiatives(props: {
  root: string
  managerConversationId: string
  reason: string
}): Promise<{ paused: string[] }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const actor: HandoffActor = { kind: 'system', reason: props.reason }
  const { result } = runTransaction({
    database: store.database,
    run: (): string[] => {
      const initiatives = store.database
        .prepare(
          `SELECT id, status, authorization_id FROM initiatives
           WHERE project_id = ? AND manager_conversation_id = ? AND status IN (${pausable.map(() => '?').join(', ')})`,
        )
        .all(store.projectId, props.managerConversationId, ...pausable) as Row[]
      initiatives.forEach((row) => {
        assertInitiativeTransition({ from: String(row.status) as never, to: 'paused' })
        store.database
          .prepare(
            "UPDATE initiatives SET status = 'paused', updated_at = ? WHERE id = ?",
          )
          .run(at, String(row.id))
        releaseReservedRuns({
          store,
          initiativeId: String(row.id),
          actor,
          reason: props.reason,
          at,
        })
        recordEvent({
          store,
          initiativeId: String(row.id),
          type: 'initiative_paused',
          actor,
          occurredAt: at,
          ...(row.authorization_id
            ? { authorizationId: String(row.authorization_id) }
            : {}),
          details: { reason: props.reason },
        })
      })
      return initiatives.map((row) => String(row.id))
    },
  })
  return { paused: result }
}

function endDestination(props: {
  store: HandoffStore
  conversationId: string
  reason: string
  at: string
}): { released: number; interrupted: number } {
  const { store, at } = props
  const actor: HandoffActor = { kind: 'system', reason: props.reason }
  const runs = store.database
    .prepare(
      "SELECT * FROM handoff_runs WHERE project_id = ? AND destination_conversation_id = ? AND status IN ('reserved', 'running')",
    )
    .all(store.projectId, props.conversationId) as Row[]
  runs.forEach((run) => {
    const reserved = run.status === 'reserved'
    store.database
      .prepare(
        'UPDATE handoff_runs SET status = ?, completed_at = ?, failure = ? WHERE id = ?',
      )
      .run(reserved ? 'cancelled' : 'interrupted', at, props.reason, String(run.id))
    cancelRunClarifications({ store, runId: String(run.id), reason: props.reason, at })
    store.database
      .prepare(
        `UPDATE handoffs SET status = ?, updated_at = ? WHERE id = ? AND status IN (${reserved ? "'queued'" : "'implementing', 'clarification_required'"})`,
      )
      .run(reserved ? 'queued' : 'failed', at, String(run.handoff_id))
    store.database
      .prepare(
        "UPDATE handoff_deliveries SET status = 'cancelled', failure = ?, updated_at = ? WHERE run_id = ? AND status IN ('pending', 'failed') AND purpose IN ('implementation_instructions', 'revision_instructions')",
      )
      .run(props.reason, at, String(run.id))
    recordEvent({
      store,
      initiativeId: String(run.initiative_id),
      handoffId: String(run.handoff_id),
      runId: String(run.id),
      type: reserved ? 'dispatch_released' : 'execution_interrupted',
      actor,
      occurredAt: at,
      revision: Number(run.revision),
      details: { reason: props.reason },
    })
  })
  const assignments = store.database
    .prepare(
      'SELECT id, handoff_id FROM handoff_assignments WHERE project_id = ? AND conversation_id = ? AND ended_at IS NULL',
    )
    .all(store.projectId, props.conversationId) as Row[]
  assignments.forEach((assignment) => {
    store.database
      .prepare(
        'UPDATE handoff_assignments SET ended_at = ?, ended_reason = ? WHERE id = ?',
      )
      .run(at, props.reason, String(assignment.id))
  })
  purgeConversationRunSnapshots({ store, conversationId: props.conversationId })
  return {
    released: runs.filter((run) => run.status === 'reserved').length,
    interrupted: runs.filter((run) => run.status === 'running').length,
  }
}

/**
 * Called while the runtime holds the conversation's lock and before its file
 * is removed, so no reservation can start a turn in a conversation that is
 * going away. Runs reserved there are released and their handoffs stay
 * queued, so the coordinator assigns a replacement; a run whose turn already
 * ended without being settled is recorded as interrupted. The open assignment
 * ends with the reason; earlier assignments stay in the history.
 */
export async function settleRemovedConversation(props: {
  root: string
  conversationId: string
  reason: string
}): Promise<{ released: number; interrupted: number }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: () =>
      endDestination({
        store,
        conversationId: props.conversationId,
        reason: props.reason,
        at,
      }),
  })
  return result
}
