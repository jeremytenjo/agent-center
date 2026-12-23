import type { HandoffRuntimePort } from '../../../../../modules/handoffs/server/handoffCoordinator/utils/handoffRuntimePort'
import type { ConversationRunner } from '../../../conversationRunner/conversationRunner'
import type { createWorkspaceCoordinator } from '../workspaceCoordination/workspaceCoordination'

/**
 * The runtime port the handoff coordinator drives, built from the
 * supervisor's own conversation runner, locks, and workspace coordinator, so
 * handoff turns share every guarantee of ordinary turns. A provider question
 * (non-privileged) and a permission request (privileged) are reported
 * separately: only questions may ever be routed to a Manager.
 */
export function createHandoffRuntimePort(props: {
  conversations: Pick<ConversationRunner, 'inspect' | 'busy' | 'answerQuestion'>
  isActive: (conversationId: string) => boolean
  ownershipUncertain: (conversationId: string) => Promise<boolean>
  withLock: <T>(key: string, action: () => Promise<T>) => Promise<T>
  startTurn: HandoffRuntimePort['send']
  stopConversation: (conversationId: string) => Promise<unknown>
  workspace: Pick<
    ReturnType<typeof createWorkspaceCoordinator>,
    'checkWorkspace' | 'sharesWorkspace'
  >
}): HandoffRuntimePort {
  const lock = <T>(id: string, action: () => Promise<T>) =>
    props.withLock(`conversation/${id}`, action)
  return {
    withConversationLock: lock,
    inspect: async (id) => {
      const state = await props.conversations.inspect({ conversationId: id })
      return {
        busy: state.busy || props.isActive(id),
        ownershipUncertain: await props.ownershipUncertain(id),
        runtimeError: state.runtimeError,
        question: state.question ?? null,
        approval: state.approval ?? null,
        activities: state.activities as Record<string, unknown>[],
        model: state.model,
        runtime: state.runtime,
      }
    },
    send: (args) => props.startTurn(args),
    stop: (id) =>
      lock(id, async () =>
        props.conversations.busy({ conversationId: id })
          ? props.stopConversation(id)
          : undefined,
      ),
    checkWorkspace: (args) => props.workspace.checkWorkspace(args),
    sharesWorkspace: (args) => props.workspace.sharesWorkspace(args),
    answerQuestion: (args) => props.conversations.answerQuestion(args),
  }
}
