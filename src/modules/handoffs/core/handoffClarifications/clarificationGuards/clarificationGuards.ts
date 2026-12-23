import type { InitiativeStatus } from '../../../../../schemas/handoff.schema'
import {
  type HandoffStore,
  readInitiativeRow,
  readActiveAuthorization,
  type Row,
  toRun,
  invalidTransition,
  readHandoffRow,
  conflict,
} from '../../utils/handoffStore'
import type { HandoffClarification } from '../../../../../schemas/handoffClarification.schema'
import { readClarificationRow } from '../clarificationRecords'
import { assertOwnedByCaller } from '../../handoffConversations/handoffConversations'

/**
 * Manager-mediated clarification: the named operations that move a
 * clarification through its lifecycle. Identities come from the caller's
 * runtime credential (implementation or Manager conversation) or from the
 * trusted desktop host (the user's decision); none are accepted from input.
 * Every change is a conditional update inside one transaction, so a second,
 * late, or concurrent answer finds the clarification already moved and fails.
 */

/** Questions one run may route to its Manager; later questions go to the run's report. */
export const MAX_CLARIFICATIONS_PER_RUN = 5

/** Escalations one run may raise to the user before Agent Center stops autonomous handling. */
export const MAX_ESCALATIONS_PER_RUN = 2

/** Initiative states in which a recorded question or answer may still lead to work. */
const continuingStatuses: InitiativeStatus[] = [
  'authorized',
  'active',
  'paused',
  'awaiting_decision',
]

export const normalize = (text: string): string =>
  text.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Whether the initiative's current authorization still covers questions and
 * answers. A paused initiative keeps them (delivery waits for resume); a
 * revoked, re-scoped, or closed one does not.
 */
export function authorizedForClarification(props: {
  store: HandoffStore
  initiativeId: string
}): {
  authorized: boolean
  reason: string | null
  scopeVersion: number
} {
  const initiative = readInitiativeRow(props)
  const authorization = readActiveAuthorization(props)
  const authorized =
    continuingStatuses.includes(initiative.status) &&
    authorization?.scopeVersion === initiative.currentScopeVersion
  return {
    authorized,
    scopeVersion: initiative.currentScopeVersion,
    reason: authorized
      ? null
      : initiative.status === 'awaiting_authorization'
        ? 'The initiative is waiting for the user to authorize a new scope.'
        : `The initiative is ${initiative.status.replaceAll('_', ' ')} and its authorization does not cover new work.`,
  }
}

export const instructionsSent = (props: {
  store: HandoffStore
  runId: string
}): boolean =>
  Boolean(
    props.store.database
      .prepare(
        "SELECT 1 FROM handoff_deliveries WHERE run_id = ? AND purpose IN ('implementation_instructions', 'revision_instructions') AND (submitted_at IS NOT NULL OR status = 'delivered') LIMIT 1",
      )
      .get(props.runId),
  )

export const answerHandedOver = (props: {
  store: HandoffStore
  clarificationId: string
}): boolean =>
  Boolean(
    props.store.database
      .prepare(
        "SELECT 1 FROM handoff_deliveries WHERE idempotency_key = ? AND project_id = ? AND (submitted_at IS NOT NULL OR status = 'delivered')",
      )
      .get(`clarification:${props.clarificationId}:response`, props.store.projectId),
  )

export function readRunningRunOf(props: { store: HandoffStore; conversationId: string }) {
  const row = props.store.database
    .prepare(
      "SELECT * FROM handoff_runs WHERE project_id = ? AND destination_conversation_id = ? AND status IN ('reserved', 'running') ORDER BY created_at DESC LIMIT 1",
    )
    .get(props.store.projectId, props.conversationId) as Row | undefined
  return row ? toRun(row) : null
}

export type Limited = { limited: string }

/** Reads a clarification for its owning Manager, verifying ownership. */
export function readOwned(props: {
  store: HandoffStore
  clarificationId: string
  callerConversationId: string
}): HandoffClarification {
  const clarification = readClarificationRow(props)
  assertOwnedByCaller({
    callerConversationId: props.callerConversationId,
    managerConversationId: clarification.managerConversationId,
  })
  return clarification
}

export function assertRunStillWaiting(props: {
  store: HandoffStore
  clarification: HandoffClarification
}): void {
  const run = props.store.database
    .prepare('SELECT status FROM handoff_runs WHERE id = ?')
    .get(props.clarification.runId) as { status: string }
  if (run.status !== 'running')
    throw invalidTransition(
      `The run that asked this question has ended (${run.status}); the question no longer waits for an answer.`,
    )
  const handoff = readHandoffRow({
    store: props.store,
    handoffId: props.clarification.handoffId,
  })
  if (handoff.status === 'cancelled')
    throw invalidTransition(
      'The handoff was cancelled; the question no longer waits for an answer.',
    )
}

export function updateOpen(props: {
  store: HandoffStore
  clarification: HandoffClarification
  from: HandoffClarification['status']
  set: string
  values: (string | null)[]
}): void {
  const result = props.store.database
    .prepare(
      `UPDATE handoff_clarifications SET ${props.set} WHERE id = ? AND status = '${props.from}'`,
    )
    .run(...props.values, props.clarification.id)
  if (Number(result.changes) !== 1)
    throw conflict('This clarification was already answered or changed. Read it again.')
}
