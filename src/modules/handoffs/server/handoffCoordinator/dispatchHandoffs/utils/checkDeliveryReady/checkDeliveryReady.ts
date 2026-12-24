import type { CoordinatorContext } from '../../../utils/coordinatorContext'
import type { HandoffRuntimePort } from '../../../utils/handoffRuntimePort'
import {
  type openHandoffStore,
  initiativeExecutable,
} from '../../../../../core/handoffWork/handoffWork'
import {
  requireManagerConversation,
  requireDestinationConversation,
} from '../../../../../core/handoffConversations/handoffConversations'
import { noteHandoffWaiting } from '../../../../../core/handoffWaiting/handoffWaiting'
import { flagHandoffAttention } from '../../../../../core/handoffDispatch/handoffDispatch'
import type { HandoffRun } from '../../../../../../../schemas/handoff.schema'
import { readConversation, messageOf } from '../../../utils/coordinatorHelpers'

type Ready =
  | { ready: false }
  | {
      ready: true
      state: Awaited<ReturnType<HandoffRuntimePort['inspect']>>
      destConversation: Awaited<ReturnType<typeof readConversation>>
    }

/**
 * Whether the run can be delivered now. Releases it back to the queue when its
 * conversations or initiative no longer allow it, and waits while the
 * destination or its workspace is busy.
 */
export async function checkDeliveryReady(props: {
  coordinator: CoordinatorContext
  run: HandoffRun
  managerConversationId: string
  store: Awaited<ReturnType<typeof openHandoffStore>>['store']
  release: (reason: string, requeue: boolean) => Promise<unknown>
}): Promise<Ready> {
  const { root, runtime } = props.coordinator
  const { run, store, release } = props
  const conversationId = run.destinationConversationId
  try {
    await requireManagerConversation({
      root,
      conversationId: props.managerConversationId,
    })
    await requireDestinationConversation({
      root,
      conversationId,
      managerConversationId: props.managerConversationId,
    })
  } catch (error) {
    await release(messageOf(error), true)
    return { ready: false }
  }
  if (!initiativeExecutable({ store, initiativeId: run.initiativeId }).executable) {
    await release('The initiative cannot start new work right now.', true)
    return { ready: false }
  }
  const state = await runtime.inspect(conversationId)
  if (state.busy || state.ownershipUncertain) return { ready: false }
  const destConversation = await readConversation({ root, conversationId })
  const workspaceCheck = await runtime.checkWorkspace?.({
    conversationId,
    usesWorktree: destConversation?.agentWorktree !== false,
    excludeHandoffId: run.handoffId,
  })
  if (workspaceCheck?.busy) {
    await noteHandoffWaiting({
      root,
      handoffId: run.handoffId,
      reason:
        workspaceCheck.reason ??
        'Another agent conversation is using the shared project checkout.',
    })
    return { ready: false }
  }
  if (state.runtimeError) {
    await release(state.runtimeError, true)
    await flagHandoffAttention({
      root,
      handoffId: run.handoffId,
      reason: `The implementation conversation cannot run: ${state.runtimeError}`,
    })
    return { ready: false }
  }
  return { ready: true, state, destConversation }
}
