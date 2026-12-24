import type { ConversationHandoffMarker } from '../../../../../../schemas/handoff.schema'
import type { HandoffClarification } from '../../../../../../schemas/handoffClarification.schema'
import { buildClarificationAnswerMessage } from '../../../../core/handoffMessages/clarificationMessages'
import {
  initiativeExecutable,
  markDeliverySubmission,
  openHandoffStore,
  readRunContext,
} from '../../../../core/handoffWork/handoffWork'
import { recordHandoffDelivery } from '../../../../core/handoffDeliveries/handoffDeliveries'
import { readConversation } from '../coordinatorHelpers'
import { answerRuntimeQuestion } from '../answerRuntimeQuestion/answerRuntimeQuestion'
import {
  type ClarificationRuntime,
  deliveredMessage,
  finishDelivery,
  failAttempt,
} from '../clarificationDelivery/clarificationDelivery'

/** Brings the Manager's recorded answer to the exact interaction waiting for it. */
export async function deliverAnswer(props: {
  steps: ClarificationRuntime
  clarification: HandoffClarification
}): Promise<void> {
  const { root, runtime } = props.steps
  const { clarification } = props
  const { store } = await openHandoffStore({ root })
  if (
    !initiativeExecutable({ store, initiativeId: clarification.initiativeId }).executable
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
    await finishDelivery({ root, delivery, message: null, clarification })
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
      const found = await deliveredMessage({
        root,
        conversationId: conversationId,
        deliveryId: delivery.id,
      })
      if (found) {
        await finishDelivery({ root, delivery, message: found, clarification })
        return
      }
      await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: false })
    }
    if (clarification.source === 'runtime_question') {
      await answerRuntimeQuestion({
        steps: props.steps,
        clarification,
        delivery,
        state,
        marker,
        store,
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
      const found = await deliveredMessage({
        root,
        conversationId: conversationId,
        deliveryId: delivery.id,
      })
      if (found) await finishDelivery({ root, delivery, message: found, clarification })
      else await failAttempt({ root, delivery, error, clarification })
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
  })
}
