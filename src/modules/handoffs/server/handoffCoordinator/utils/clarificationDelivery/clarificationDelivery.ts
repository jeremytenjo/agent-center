import type { AgentConversationMessage } from '../../../../../../schemas/agentType.schema'
import type { HandoffDelivery } from '../../../../../../schemas/handoff.schema'
import type { HandoffClarification } from '../../../../../../schemas/handoffClarification.schema'
import { flagHandoffAttention } from '../../../../core/handoffDispatch/handoffDispatch'
import { markDeliverySubmission } from '../../../../core/handoffWork/handoffWork'
import { recordHandoffDeliveryOutcome } from '../../../../core/handoffDeliveries/handoffDeliveries'
import { settleClarification } from '../../../../core/handoffClarifications/handoffClarifications'
import type { HandoffRuntimePort } from '../handoffRuntimePort'
import { findDeliveredMessage } from '../threadEvidence'
import { messageOf, readConversation, MAX_DELIVERY_ATTEMPTS } from '../coordinatorHelpers'

export type ClarificationRuntime = { root: string; runtime: HandoffRuntimePort }

type PendingQuestion = { id: string; questions: unknown[] }

export const pendingQuestion = (value: unknown): PendingQuestion | null =>
  value &&
  typeof value === 'object' &&
  typeof (value as PendingQuestion).id === 'string' &&
  Array.isArray((value as PendingQuestion).questions)
    ? (value as PendingQuestion)
    : null

/** The message a delivery left in the conversation's thread, if it got there. */
export async function deliveredMessage(props: {
  root: string
  conversationId: string
  deliveryId: string
}) {
  const conversation = await readConversation({
    root: props.root,
    conversationId: props.conversationId,
  })
  return conversation
    ? findDeliveredMessage({ conversation, deliveryId: props.deliveryId }).message
    : null
}

/** Records the delivery as delivered and, for answers, the clarification as resolved. */
export async function finishDelivery(props: {
  root: string
  delivery: HandoffDelivery
  message: AgentConversationMessage | null
  clarification?: HandoffClarification
}) {
  await recordHandoffDeliveryOutcome({
    root: props.root,
    deliveryId: props.delivery.id,
    outcome: { status: 'delivered', messageId: props.message?.id ?? props.delivery.id },
  })
  if (props.clarification)
    await settleClarification({
      root: props.root,
      clarificationId: props.clarification.id,
      outcome: 'resolved',
    })
}

/** A failed attempt; after the last one, the user is asked to look. */
export async function failAttempt(props: {
  root: string
  delivery: HandoffDelivery
  error: unknown
  clarification: HandoffClarification
}) {
  await markDeliverySubmission({
    root: props.root,
    deliveryId: props.delivery.id,
    submitted: false,
  })
  const { delivery } = await recordHandoffDeliveryOutcome({
    root: props.root,
    deliveryId: props.delivery.id,
    outcome: { status: 'failed', failure: messageOf(props.error).slice(0, 4_000) },
  })
  if (delivery.attemptCount < MAX_DELIVERY_ATTEMPTS) return
  if (delivery.purpose === 'clarification_response')
    await settleClarification({
      root: props.root,
      clarificationId: props.clarification.id,
      outcome: 'failed',
      note: messageOf(props.error).slice(0, 500),
    })
  else
    await flagHandoffAttention({
      root: props.root,
      handoffId: props.clarification.handoffId,
      runId: props.clarification.runId,
      reason:
        `A question could not be delivered to the Manager: ${messageOf(props.error)}`.slice(
          0,
          1_000,
        ),
    })
}
