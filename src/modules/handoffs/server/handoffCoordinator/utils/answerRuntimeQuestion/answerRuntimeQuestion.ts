import type {
  ConversationHandoffMarker,
  HandoffDelivery,
} from '../../../../../../schemas/handoff.schema'
import type { HandoffRuntimePort } from '../handoffRuntimePort'
import type { HandoffClarification } from '../../../../../../schemas/handoffClarification.schema'
import { clarificationRuntimeAnswer } from '../../../../core/handoffMessages/clarificationMessages'
import {
  markDeliverySubmission,
  openHandoffStore,
} from '../../../../core/handoffWork/handoffWork'
import { readStoredQuestion } from '../../../../core/handoffClarifications/clarificationRecords'
import { recordHandoffDeliveryOutcome } from '../../../../core/handoffDeliveries/handoffDeliveries'
import { settleClarification } from '../../../../core/handoffClarifications/handoffClarifications'
import { messageOf } from '../coordinatorHelpers'
import {
  type ClarificationRuntime,
  pendingQuestion,
  deliveredMessage,
  finishDelivery,
} from '../clarificationDelivery/clarificationDelivery'

/**
 * Answers the provider question the run is waiting on. A question that stopped
 * waiting, or a runtime that cannot take answers, settles the clarification;
 * an answer the provider refuses cancels the delivery, so only one answer lands.
 */
export async function answerRuntimeQuestion(props: {
  steps: ClarificationRuntime
  clarification: HandoffClarification
  delivery: HandoffDelivery
  state: Awaited<ReturnType<HandoffRuntimePort['inspect']>>
  marker: ConversationHandoffMarker
  store: Awaited<ReturnType<typeof openHandoffStore>>['store']
}): Promise<void> {
  const { root, runtime } = props.steps
  const { clarification, delivery, state, marker, store } = props
  const conversationId = clarification.implementationConversationId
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
    const found = await deliveredMessage({
      root,
      conversationId: conversationId,
      deliveryId: delivery.id,
    })
    if (found) {
      await finishDelivery({ root, delivery, message: found, clarification })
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
    root,
    delivery,
    message: await deliveredMessage({
      root,
      conversationId: conversationId,
      deliveryId: delivery.id,
    }),
    clarification,
  })
}
