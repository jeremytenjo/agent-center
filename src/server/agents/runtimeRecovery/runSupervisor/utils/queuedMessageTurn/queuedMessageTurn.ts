import type { SupervisorState } from '../../supervisorState/supervisorState'
import type {
  MessageQueueTarget,
  QueuedMessage,
} from '../../../../messageQueue/messageQueueStore/messageQueueStore'
import { dispatchSupervisorMethod } from '../../dispatchSupervisorMethod/dispatchSupervisorMethod'

/**
 * Whether a queued message's target can take a turn: not responding, not
 * starting, with no turn of its own held for the shared checkout, and not
 * owned by an earlier process. Takes no agent locks.
 */
export async function isQueueTargetIdle(
  state: SupervisorState,
  target: MessageQueueTarget,
): Promise<boolean> {
  if (target.kind === 'conversation') {
    const id = target.conversationId
    if (state.genericActive.has(id) || state.conversations.busy({ conversationId: id }))
      return false
    const held = await state.workspace.waitingFor(id)
    if (held.queuedCount > 0) return false
    return !(await state.ownershipUncertain(id))
  }
  const id = state.key(target.featureId, target.agentId)
  return !(
    state.starting.has(id) ||
    state.active.has(id) ||
    state.runner.featureAgentBusy({
      featureId: target.featureId,
      agentId: target.agentId,
    })
  )
}

/** Sends one queued message through the same path a typed message takes. */
export function sendQueuedMessage(
  state: SupervisorState,
  target: MessageQueueTarget,
  message: QueuedMessage,
): Promise<unknown> {
  const attachments = message.attachments.map((file) => ({
    name: file.name,
    uploadId: file.uploadId,
  }))
  return target.kind === 'conversation'
    ? dispatchSupervisorMethod(state, {
        method: 'conversationSend',
        args: {
          conversationId: target.conversationId,
          message: message.text,
          attachments,
        },
      })
    : dispatchSupervisorMethod(state, {
        method: 'sendFeature',
        args: {
          featureId: target.featureId,
          agentId: target.agentId,
          message: message.text,
          attachments,
        },
      })
}
