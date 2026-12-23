import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { isAgentCenterError } from '../../../../../core/errors/AgentCenterError'
import type {
  AgentConversation,
  AgentConversationMessage,
} from '../../../../../schemas/agentType.schema'
import type {
  ConversationHandoffMarker,
  HandoffDelivery,
  HandoffRun,
} from '../../../../../schemas/handoff.schema'
import type { HandoffClarification } from '../../../../../schemas/handoffClarification.schema'
import {
  buildClarificationAnswerMessage,
  buildClarificationRequestMessage,
  clarificationRuntimeAnswer,
} from '../../../core/handoffMessages/clarificationMessages'
import { clearHandoffAttention } from '../../../core/handoffWaiting/handoffWaiting'
import {
  flagHandoffAttention,
  markHandoffClarification,
} from '../../../core/handoffDispatch/handoffDispatch'
import {
  initiativeExecutable,
  markDeliverySubmission,
  openHandoffStore,
  readRunContext,
} from '../../../core/handoffWork/handoffWork'
import { listOpenClarifications } from '../../../core/handoffClarifications/clarificationQueries'
import { markRunPermission } from '../../../core/handoffPermissions/handoffPermissions'
import {
  readOpenClarification,
  readStoredQuestion,
} from '../../../core/handoffClarifications/clarificationRecords'
import {
  recordHandoffDelivery,
  recordHandoffDeliveryOutcome,
} from '../../../core/handoffDeliveries/handoffDeliveries'
import { settleClarification } from '../../../core/handoffClarifications/handoffClarifications'
import { routeRuntimeQuestion } from '../../../core/handoffClarifications/requestClarification/requestClarification'
import type { HandoffRuntimePort } from './handoffRuntimePort'
import { summarizeRunEvidence } from '../../handoffObservability/summarizeRunEvidence'
import { findDeliveredMessage } from './threadEvidence'

/**
 * The coordinator's clarification steps. A question moves through durable
 * records only, so a restarted runtime continues where the last one stopped:
 * - a provider question in a live handoff turn becomes a clarification routed
 *   to the run's Manager; a permission request never does;
 * - a question (or the user's decision on an escalated one) reaches the
 *   Manager as a turn, once, when the Manager is idle, its workspace is free,
 *   and the initiative may continue;
 * - the Manager's answer reaches the exact waiting interaction: the pending
 *   provider question, or a continuation turn of the same run. It goes only
 *   after the Manager's turn ended and the implementation's workspace is
 *   free, and only while the initiative may continue.
 * Each send is marked before it starts, and recovery reads the thread for the
 * delivered message before sending again.
 */

const MAX_DELIVERY_ATTEMPTS = 3
const UNAVAILABLE_MANAGER =
  'The Manager conversation that owns this question is unavailable, so the question cannot be answered automatically. Open the implementation conversation, or restore the Manager.'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

type PendingQuestion = { id: string; questions: unknown[] }

const pendingQuestion = (value: unknown): PendingQuestion | null =>
  value &&
  typeof value === 'object' &&
  typeof (value as PendingQuestion).id === 'string' &&
  Array.isArray((value as PendingQuestion).questions)
    ? (value as PendingQuestion)
    : null

async function readConversation(props: {
  root: string
  conversationId: string
}): Promise<AgentConversation | null> {
  try {
    return await getAgentConversation({ root: props.root, id: props.conversationId })
  } catch (error) {
    if (isAgentCenterError(error)) return null
    throw error
  }
}

export function createClarificationSteps(props: {
  root: string
  runtime: HandoffRuntimePort
}) {
  const { root, runtime } = props

  const delivered = async (conversationId: string, deliveryId: string) => {
    const conversation = await readConversation({ root, conversationId })
    return conversation
      ? findDeliveredMessage({ conversation, deliveryId }).message
      : null
  }

  /** Records the delivery as delivered and, for answers, the clarification as resolved. */
  const finishDelivery = async (args: {
    delivery: HandoffDelivery
    message: AgentConversationMessage | null
    clarification?: HandoffClarification
  }) => {
    await recordHandoffDeliveryOutcome({
      root,
      deliveryId: args.delivery.id,
      outcome: { status: 'delivered', messageId: args.message?.id ?? args.delivery.id },
    })
    if (args.clarification)
      await settleClarification({
        root,
        clarificationId: args.clarification.id,
        outcome: 'resolved',
      })
  }

  /** A failed attempt; after the last one, the user is asked to look. */
  const failAttempt = async (args: {
    delivery: HandoffDelivery
    error: unknown
    clarification: HandoffClarification
  }) => {
    await markDeliverySubmission({ root, deliveryId: args.delivery.id, submitted: false })
    const { delivery } = await recordHandoffDeliveryOutcome({
      root,
      deliveryId: args.delivery.id,
      outcome: { status: 'failed', failure: messageOf(args.error).slice(0, 4_000) },
    })
    if (delivery.attemptCount < MAX_DELIVERY_ATTEMPTS) return
    if (delivery.purpose === 'clarification_response')
      await settleClarification({
        root,
        clarificationId: args.clarification.id,
        outcome: 'failed',
        note: messageOf(args.error).slice(0, 500),
      })
    else
      await flagHandoffAttention({
        root,
        handoffId: args.clarification.handoffId,
        runId: args.clarification.runId,
        reason:
          `A question could not be delivered to the Manager: ${messageOf(args.error)}`.slice(
            0,
            1_000,
          ),
      })
  }

  /**
   * A handoff turn is live. Route a new provider question to the Manager;
   * keep a permission request (or a question that cannot be routed) with the
   * user; notice when a routed question stopped waiting.
   */
  const observeBusyRun = async (args: {
    run: HandoffRun
    state: Awaited<ReturnType<HandoffRuntimePort['inspect']>>
  }): Promise<void> => {
    const { run, state } = args
    const { store } = await openHandoffStore({ root })
    const question = pendingQuestion(state.question)
    let { clarification: open } = readOpenClarification({ store, runId: run.id })
    if (
      open?.source === 'runtime_question' &&
      open.status !== 'answered' &&
      question?.id !== open.runtimeQuestionId
    ) {
      await settleClarification({
        root,
        clarificationId: open.id,
        outcome: 'expired',
        note: 'The question stopped waiting before the Manager answered (answered in the implementation conversation, timed out, or withdrawn).',
      })
      open = null
    }
    let routed = Boolean(open)
    // A live turn may still be writing, so its Manager cannot run beside it
    // in the same checkout: a provider question there stays with the user.
    const manager = store.database
      .prepare('SELECT manager_conversation_id FROM handoffs WHERE id = ?')
      .get(run.handoffId) as { manager_conversation_id: string } | undefined
    const shared =
      Boolean(question && !open && manager) &&
      Boolean(
        await runtime.sharesWorkspace?.({
          conversationId: run.destinationConversationId,
          otherConversationId: manager?.manager_conversation_id ?? '',
        }),
      )
    if (question && !open && !shared) {
      const result = await routeRuntimeQuestion({ root, runId: run.id, question })
      routed = Boolean(
        result.clarification &&
        ['awaiting_manager', 'awaiting_user', 'answered'].includes(
          result.clarification.status,
        ),
      )
    }
    // A permission request is privileged: it is the user's, whatever else is
    // open, and attention counts it on its own from the run.
    await markRunPermission({ root, runId: run.id, pending: Boolean(state.approval) })
    const userWaits = Boolean(state.approval) || (Boolean(question) && !routed)
    if (userWaits || !routed)
      await markHandoffClarification({ root, runId: run.id, waiting: userWaits })
  }

  /**
   * A handoff turn ended. A run whose agent asked through its tool stays open
   * and waits for the answer instead of being settled; a provider question
   * cannot outlive its turn, so it expires.
   */
  const holdsSuspendedRun = async (args: { run: HandoffRun }): Promise<boolean> => {
    // A provider permission cannot outlive the turn that asked for it.
    await markRunPermission({ root, runId: args.run.id, pending: false })
    const { store } = await openHandoffStore({ root })
    const { clarification } = readOpenClarification({ store, runId: args.run.id })
    if (!clarification) return false
    if (clarification.source === 'agent_tool') {
      // Asked before the run was marked started: the handoff still says implementing.
      await markHandoffClarification({
        root,
        runId: args.run.id,
        waiting: true,
        clarificationId: clarification.id,
      })
      return true
    }
    await settleClarification({
      root,
      clarificationId: clarification.id,
      outcome: 'expired',
      note: 'The implementation turn ended before the answer arrived.',
    })
    return false
  }

  /** Brings a question, or the user's decision on it, to the Manager as a turn. */
  const deliverToManager = async (clarification: HandoffClarification): Promise<void> => {
    const { store } = await openHandoffStore({ root })
    const { executable, initiative } = initiativeExecutable({
      store,
      initiativeId: clarification.initiativeId,
    })
    const stage = clarification.decision ? 'decision' : 'question'
    const { delivery } = await recordHandoffDelivery({
      root,
      input: {
        handoffId: clarification.handoffId,
        purpose: 'clarification_request',
        idempotencyKey:
          stage === 'question'
            ? `clarification:${clarification.id}:question`
            : `clarification:${clarification.id}:decision:v${initiative.currentScopeVersion}`,
        revision: clarification.revision,
        runId: clarification.runId,
      },
    })
    if (delivery.status === 'delivered' || delivery.status === 'cancelled') return
    const handoff = store.database
      .prepare('SELECT status FROM handoffs WHERE id = ?')
      .get(clarification.handoffId) as { status: string }
    if (handoff.status === 'cancelled') return
    const managerId = clarification.managerConversationId
    const manager = await readConversation({ root, conversationId: managerId })
    if (!manager || manager.archivedAt) {
      await flagHandoffAttention({
        root,
        handoffId: clarification.handoffId,
        runId: clarification.runId,
        reason: UNAVAILABLE_MANAGER,
      })
      return
    }
    await clearHandoffAttention({
      root,
      handoffId: clarification.handoffId,
      reason: UNAVAILABLE_MANAGER,
    })
    // Paused or waiting for authorization: the question keeps until work may continue.
    if (!executable) return
    await runtime.withConversationLock(managerId, async () => {
      const state = await runtime.inspect(managerId)
      if (state.busy || state.ownershipUncertain || state.runtimeError) return
      const workspace = await runtime.checkWorkspace?.({
        conversationId: managerId,
        usesWorktree: manager.agentWorktree !== false,
      })
      if (workspace?.busy) return
      if (delivery.submittedAt) {
        const found = await delivered(managerId, delivery.id)
        if (found) {
          await finishDelivery({ delivery, message: found })
          return
        }
        await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: false })
      }
      const { context } = await readRunContext({ root, runId: clarification.runId })
      const evidence =
        stage === 'question'
          ? await summarizeRunEvidence({
              root,
              handoffId: clarification.handoffId,
              runId: clarification.runId,
            })
              .then((result) => result.lines.slice(0, 16))
              .catch(() => [])
          : []
      const text = buildClarificationRequestMessage({
        context,
        clarification,
        stage,
        evidence,
        ...(stage === 'decision' &&
        initiative.currentScopeVersion > clarification.scopeVersion
          ? { authorizedScopeVersion: initiative.currentScopeVersion }
          : {}),
      }).text
      const marker: ConversationHandoffMarker = {
        kind: 'clarification_request',
        stage,
        deliveryId: delivery.id,
        clarificationId: clarification.id,
        runId: clarification.runId,
        handoffId: clarification.handoffId,
        initiativeId: clarification.initiativeId,
        revision: clarification.revision,
        handoffTitle: context.handoff.title,
        implementationConversationId: clarification.implementationConversationId,
      }
      await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: true })
      try {
        await runtime.send({ conversationId: managerId, message: text, handoff: marker })
      } catch (error) {
        const found = await delivered(managerId, delivery.id)
        if (found) await finishDelivery({ delivery, message: found })
        else await failAttempt({ delivery, error, clarification })
        return
      }
      await finishDelivery({ delivery, message: await delivered(managerId, delivery.id) })
    })
  }

  /** Brings the Manager's recorded answer to the exact interaction waiting for it. */
  const deliverAnswer = async (clarification: HandoffClarification): Promise<void> => {
    const { store } = await openHandoffStore({ root })
    if (
      !initiativeExecutable({ store, initiativeId: clarification.initiativeId })
        .executable
    )
      return
    const { delivery } = await recordHandoffDelivery({
      root,
      input: {
        handoffId: clarification.handoffId,
        purpose: 'clarification_response',
        idempotencyKey: `clarification:${clarification.id}:response`,
        revision: clarification.revision,
        runId: clarification.runId,
      },
    })
    if (delivery.status === 'cancelled') return
    const conversationId = clarification.implementationConversationId
    if (delivery.status === 'delivered') {
      await finishDelivery({ delivery, message: null, clarification })
      return
    }
    const implementation = await readConversation({ root, conversationId })
    if (!implementation) return
    // A Manager still finishing its turn in the same checkout keeps the answer waiting.
    const workspace = await runtime.checkWorkspace?.({
      conversationId,
      usesWorktree: implementation.agentWorktree !== false,
      excludeHandoffId: clarification.handoffId,
    })
    if (workspace?.busy) return
    await runtime.withConversationLock(conversationId, async () => {
      const state = await runtime.inspect(conversationId)
      if (state.ownershipUncertain) return
      const { context } = await readRunContext({ root, runId: clarification.runId })
      const marker: ConversationHandoffMarker = {
        kind: 'clarification_response',
        deliveryId: delivery.id,
        clarificationId: clarification.id,
        runId: clarification.runId,
        handoffId: clarification.handoffId,
        initiativeId: clarification.initiativeId,
        revision: clarification.revision,
        handoffTitle: context.handoff.title,
        managerConversationId: clarification.managerConversationId,
        ...(clarification.decision ? { decided: true } : {}),
      }
      if (delivery.submittedAt) {
        const found = await delivered(conversationId, delivery.id)
        if (found) {
          await finishDelivery({ delivery, message: found, clarification })
          return
        }
        await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: false })
      }
      if (clarification.source === 'runtime_question') {
        const question = pendingQuestion(state.question)
        if (
          !question ||
          question.id !== clarification.runtimeQuestionId ||
          !runtime.answerQuestion
        ) {
          await settleClarification({
            root,
            clarificationId: clarification.id,
            outcome: runtime.answerQuestion ? 'expired' : 'failed',
            note: runtime.answerQuestion
              ? 'The question stopped waiting before the Manager’s answer arrived.'
              : 'This runtime cannot receive answers to questions.',
          })
          return
        }
        const { stored } = readStoredQuestion({
          store,
          clarificationId: clarification.id,
        })
        await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: true })
        try {
          await runtime.answerQuestion({
            conversationId,
            questionId: question.id,
            answer: clarificationRuntimeAnswer({ stored, clarification }).answer,
            handoff: marker,
          })
        } catch (error) {
          const found = await delivered(conversationId, delivery.id)
          if (found) {
            await finishDelivery({ delivery, message: found, clarification })
            return
          }
          // The user answered first, or the question was withdrawn: one answer only.
          await markDeliverySubmission({
            root,
            deliveryId: delivery.id,
            submitted: false,
          })
          await recordHandoffDeliveryOutcome({
            root,
            deliveryId: delivery.id,
            outcome: { status: 'cancelled', failure: messageOf(error).slice(0, 4_000) },
          })
          await settleClarification({
            root,
            clarificationId: clarification.id,
            outcome: 'expired',
            note: messageOf(error).slice(0, 500),
          })
          return
        }
        await finishDelivery({
          delivery,
          message: await delivered(conversationId, delivery.id),
          clarification,
        })
        return
      }
      if (state.busy || state.runtimeError) return
      await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: true })
      try {
        await runtime.send({
          conversationId,
          message: buildClarificationAnswerMessage({
            clarification,
            handoffTitle: context.handoff.title,
          }).text,
          handoff: marker,
        })
      } catch (error) {
        const found = await delivered(conversationId, delivery.id)
        if (found) await finishDelivery({ delivery, message: found, clarification })
        else await failAttempt({ delivery, error, clarification })
        return
      }
      await finishDelivery({
        delivery,
        message: await delivered(conversationId, delivery.id),
        clarification,
      })
    })
  }

  /** Moves every open clarification one safe step. */
  const advanceAll = async (guard: (action: () => Promise<unknown>) => Promise<void>) => {
    const { store } = await openHandoffStore({ root })
    for (const clarification of listOpenClarifications({ store }).clarifications) {
      if (clarification.status === 'awaiting_manager')
        await guard(() => deliverToManager(clarification))
      else if (clarification.status === 'answered')
        await guard(() => deliverAnswer(clarification))
    }
  }

  return { observeBusyRun, holdsSuspendedRun, advanceAll }
}
