import type { ConversationHandoffMarker } from '../../../../../../schemas/handoff.schema'
import type { HandoffClarification } from '../../../../../../schemas/handoffClarification.schema'
import { buildClarificationRequestMessage } from '../../../../core/handoffMessages/clarificationMessages'
import { clearHandoffAttention } from '../../../../core/handoffWaiting/handoffWaiting'
import { flagHandoffAttention } from '../../../../core/handoffDispatch/handoffDispatch'
import {
  initiativeExecutable,
  markDeliverySubmission,
  openHandoffStore,
  readRunContext,
} from '../../../../core/handoffWork/handoffWork'
import { recordHandoffDelivery } from '../../../../core/handoffDeliveries/handoffDeliveries'
import { summarizeRunEvidence } from '../../../handoffObservability/summarizeRunEvidence'
import { readConversation } from '../coordinatorHelpers'
import {
  type ClarificationRuntime,
  deliveredMessage,
  finishDelivery,
  failAttempt,
} from '../clarificationDelivery/clarificationDelivery'

const UNAVAILABLE_MANAGER =
  'The Manager conversation that owns this question is unavailable, so the question cannot be answered automatically. Open the implementation conversation, or restore the Manager.'

/** Brings a question, or the user's decision on it, to the Manager as a turn. */
export async function deliverToManager(props: {
  steps: ClarificationRuntime
  clarification: HandoffClarification
}): Promise<void> {
  const { root, runtime } = props.steps
  const { clarification } = props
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
      const found = await deliveredMessage({
        root,
        conversationId: managerId,
        deliveryId: delivery.id,
      })
      if (found) {
        await finishDelivery({ root, delivery, message: found })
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
      const found = await deliveredMessage({
        root,
        conversationId: managerId,
        deliveryId: delivery.id,
      })
      if (found) await finishDelivery({ root, delivery, message: found })
      else await failAttempt({ root, delivery, error, clarification })
      return
    }
    await finishDelivery({
      root,
      delivery,
      message: await deliveredMessage({
        root,
        conversationId: managerId,
        deliveryId: delivery.id,
      }),
    })
  })
}
