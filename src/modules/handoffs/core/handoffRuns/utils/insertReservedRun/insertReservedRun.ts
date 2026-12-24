import {
  readActiveAuthorization,
  readHandoffRow,
  readInitiativeRow,
  recordEvent,
  type HandoffStore,
} from '../../../utils/handoffStore'
type Authorization = NonNullable<ReturnType<typeof readActiveAuthorization>>

/**
 * Records the reserved run, commits the revision it runs, queues the handoff,
 * activates an authorized initiative, and records the dispatch request.
 */
export function insertReservedRun(props: {
  store: HandoffStore
  handoff: ReturnType<typeof readHandoffRow>
  initiative: ReturnType<typeof readInitiativeRow>
  authorization: Authorization
  id: string
  at: string
}) {
  const { store, handoff, initiative, authorization, id, at } = props
  const assignment = store.database
    .prepare(
      'SELECT id FROM handoff_assignments WHERE handoff_id = ? AND ended_at IS NULL',
    )
    .get(handoff.id) as { id: string }
  store.database
    .prepare(
      `INSERT INTO handoff_runs (id, project_id, initiative_id, handoff_id, revision, authorization_id, scope_version, assignment_id, destination_conversation_id, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?)`,
    )
    .run(
      id,
      store.projectId,
      initiative.id,
      handoff.id,
      handoff.currentRevision,
      authorization.id,
      authorization.scopeVersion,
      assignment.id,
      handoff.destinationConversationId,
      at,
    )
  store.database
    .prepare(
      'UPDATE handoff_revisions SET committed_at = ? WHERE handoff_id = ? AND revision = ? AND committed_at IS NULL',
    )
    .run(at, handoff.id, handoff.currentRevision)
  store.database
    .prepare(
      "UPDATE handoffs SET status = 'queued', attention_reason = NULL, updated_at = ? WHERE id = ?",
    )
    .run(at, handoff.id)
  if (initiative.status === 'authorized')
    store.database
      .prepare("UPDATE initiatives SET status = 'active', updated_at = ? WHERE id = ?")
      .run(at, initiative.id)
  recordEvent({
    store,
    initiativeId: initiative.id,
    handoffId: handoff.id,
    runId: id,
    type: 'dispatch_requested',
    actor: { kind: 'conversation', conversationId: handoff.managerConversationId },
    occurredAt: at,
    revision: handoff.currentRevision,
    scopeVersion: authorization.scopeVersion,
    authorizationId: authorization.id,
    details: { destinationConversationId: handoff.destinationConversationId },
  })
}
