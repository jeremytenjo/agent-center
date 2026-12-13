import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import { now, openHandoffStore, recordEvent } from '../utils/handoffStore'

/**
 * Mirrors whether an active run's runtime is waiting for the user on a
 * provider permission. The approval itself stays in the existing approval
 * interaction, where only the user answers it; nothing here approves,
 * denies or forwards anything, and no Manager tool calls it. The flag is
 * what lets attention count the permission on its own, even while a routine
 * question for the same run is with the Manager. It changes only on an
 * actual transition, so a coordinator that keeps observing the same pending
 * approval records one event, not one per cycle.
 */
export async function markRunPermission(props: {
  root: string
  runId: string
  pending: boolean
}): Promise<{ changed: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { changed: boolean } => {
      const run = store.database
        .prepare(
          "SELECT handoff_id, initiative_id, revision, destination_conversation_id, permission_requested_at FROM handoff_runs WHERE id = ? AND project_id = ? AND status IN ('reserved', 'running')",
        )
        .get(props.runId, store.projectId) as
        | {
            handoff_id: string
            initiative_id: string
            revision: number
            destination_conversation_id: string
            permission_requested_at: string | null
          }
        | undefined
      if (!run || Boolean(run.permission_requested_at) === props.pending)
        return { changed: false }
      store.database
        .prepare('UPDATE handoff_runs SET permission_requested_at = ? WHERE id = ?')
        .run(props.pending ? at : null, props.runId)
      recordEvent({
        store,
        initiativeId: run.initiative_id,
        handoffId: run.handoff_id,
        runId: props.runId,
        type: props.pending ? 'permission_requested' : 'permission_resolved',
        actor: { kind: 'conversation', conversationId: run.destination_conversation_id },
        occurredAt: at,
        revision: Number(run.revision),
      })
      return { changed: true }
    },
  })
  return result
}

/**
 * Whether a conversation is executing a handoff run right now. Its provider
 * approvals and native questions then stay with the person: the local API
 * answers them only for the desktop host, so neither the Manager nor any
 * other agent that can reach the API answers on the person's behalf.
 */
export async function hasActiveHandoffRun(props: {
  root: string
  conversationId: string
}): Promise<{ active: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const row = store.database
    .prepare(
      "SELECT 1 FROM handoff_runs WHERE project_id = ? AND destination_conversation_id = ? AND status IN ('reserved', 'running') LIMIT 1",
    )
    .get(store.projectId, props.conversationId)
  return { active: Boolean(row) }
}
