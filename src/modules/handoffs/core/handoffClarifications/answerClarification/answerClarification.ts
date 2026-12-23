import {
  type HandoffClarification,
  clarificationResponseInputSchema,
  clarificationEscalationInputSchema,
  clarificationDecisionInputSchema,
} from '../../../../../schemas/handoffClarification.schema'
import {
  parseInput,
  openHandoffStore,
  now,
  invalidTransition,
  rejected,
  recordEvent,
} from '../../utils/handoffStore'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import {
  readOwned,
  assertRunStillWaiting,
  authorizedForClarification,
  updateOpen,
  MAX_ESCALATIONS_PER_RUN,
} from '../clarificationGuards/clarificationGuards'
import { readClarificationRow } from '../clarificationRecords'
import type { HandoffActor } from '../../../../../schemas/handoff.schema'

/**
 * The Manager answers a question that waits for it. The answer is recorded
 * here and delivered by the coordinator; a paused initiative keeps it until it
 * resumes. A question escalated to the user cannot be answered until the user
 * decides.
 */
export async function respondToClarification(props: {
  root: string
  callerConversationId: string
  clarificationId: string
  input: unknown
}): Promise<{ clarification: HandoffClarification }> {
  const input = parseInput({
    schema: clarificationResponseInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const clarification = readOwned({ store, ...props })
      if (clarification.status === 'awaiting_user')
        throw invalidTransition(
          'This question was escalated to the user. Wait for their decision; it reaches you as a message.',
        )
      if (clarification.status !== 'awaiting_manager')
        throw invalidTransition(
          `This clarification is ${clarification.status.replaceAll('_', ' ')} and takes no answer.`,
        )
      assertRunStillWaiting({ store, clarification })
      const authorization = authorizedForClarification({
        store,
        initiativeId: clarification.initiativeId,
      })
      if (!authorization.authorized)
        throw invalidTransition(
          authorization.reason ?? 'The initiative is not authorized.',
        )
      if (
        input.choice &&
        clarification.options.length &&
        !clarification.options.some((option) => option.label === input.choice)
      )
        throw rejected('The choice must be one of the question’s options.')
      const response = {
        answer: input.answer,
        choice: input.choice ?? null,
        respondedBy: { kind: 'manager', conversationId: props.callerConversationId },
        respondedAt: at,
        scopeVersion: authorization.scopeVersion,
      }
      updateOpen({
        store,
        clarification,
        from: 'awaiting_manager',
        set: "status = 'answered', response_json = ?, updated_at = ?",
        values: [JSON.stringify(response), at],
      })
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type: 'clarification_answered',
        actor: { kind: 'conversation', conversationId: props.callerConversationId },
        occurredAt: at,
        revision: clarification.revision,
        scopeVersion: authorization.scopeVersion,
        details: { clarificationId: clarification.id },
      })
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
  }
}

/**
 * The Manager hands a consequential question to the user. It stays open; the
 * user's decision comes back to the Manager, which then answers. Escalating
 * never authorizes anything and never changes the scope.
 */
export async function escalateClarification(props: {
  root: string
  callerConversationId: string
  clarificationId: string
  input: unknown
}): Promise<{ clarification: HandoffClarification }> {
  const input = parseInput({
    schema: clarificationEscalationInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const clarification = readOwned({ store, ...props })
      if (clarification.status !== 'awaiting_manager' || clarification.decision)
        throw invalidTransition(
          clarification.decision
            ? 'The user already decided this question. Answer it now with handoff_clarification_respond.'
            : `This clarification is ${clarification.status.replaceAll('_', ' ')} and cannot be escalated.`,
        )
      assertRunStillWaiting({ store, clarification })
      const escalations = store.database
        .prepare(
          'SELECT COUNT(*) AS count FROM handoff_clarifications WHERE run_id = ? AND escalation_json IS NOT NULL',
        )
        .get(clarification.runId) as { count: number }
      if (Number(escalations.count) >= MAX_ESCALATIONS_PER_RUN)
        throw invalidTransition(
          `This run already escalated ${MAX_ESCALATIONS_PER_RUN} questions to the user. Answer within the authorized scope, or ask the user directly in your conversation.`,
        )
      updateOpen({
        store,
        clarification,
        from: 'awaiting_manager',
        set: "status = 'awaiting_user', escalation_json = ?, updated_at = ?",
        values: [JSON.stringify({ ...input, escalatedAt: at }), at],
      })
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type: 'clarification_escalated',
        actor: { kind: 'conversation', conversationId: props.callerConversationId },
        occurredAt: at,
        revision: clarification.revision,
        details: {
          clarificationId: clarification.id,
          reason: input.reason,
          scopeExpansion: input.scopeExpansion,
        },
      })
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
  }
}

/**
 * The user decides an escalated question, through the trusted desktop host.
 * The decision goes back to the Manager as a message; it never answers the
 * implementation agent directly and never authorizes a new scope.
 */
export async function decideClarification(props: {
  root: string
  clarificationId: string
  input: unknown
  trustedHost: boolean
}): Promise<{ clarification: HandoffClarification }> {
  if (!props.trustedHost)
    throw rejected('Only the user, through the Agent Center desktop app, decides this.')
  const input = parseInput({
    schema: clarificationDecisionInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const clarification = readClarificationRow({ store, ...props })
      if (clarification.status !== 'awaiting_user')
        throw invalidTransition(
          clarification.decision
            ? 'This decision was already recorded.'
            : `This question is ${clarification.status.replaceAll('_', ' ')} and no longer waits for a decision.`,
        )
      assertRunStillWaiting({ store, clarification })
      if (
        input.choice &&
        clarification.escalation?.alternatives.length &&
        !clarification.escalation.alternatives.includes(input.choice)
      )
        throw rejected('The choice must be one of the alternatives the Manager offered.')
      const decidedBy = { name: input.decidedBy, trusted: true }
      updateOpen({
        store,
        clarification,
        from: 'awaiting_user',
        set: "status = 'awaiting_manager', decision_json = ?, updated_at = ?",
        values: [
          JSON.stringify({
            choice: input.choice ?? null,
            note: input.note ?? null,
            decidedBy,
            decidedAt: at,
          }),
          at,
        ],
      })
      const actor: HandoffActor = { kind: 'human', ...decidedBy }
      recordEvent({
        store,
        initiativeId: clarification.initiativeId,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        type: 'clarification_decided',
        actor,
        occurredAt: at,
        revision: clarification.revision,
        details: { clarificationId: clarification.id },
      })
    },
  })
  return {
    clarification: readClarificationRow({
      store,
      clarificationId: props.clarificationId,
    }),
  }
}
