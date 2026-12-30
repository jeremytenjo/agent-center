import { SETUP_ASSISTANT_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'

/**
 * Whether a conversation belongs in the rail of the open workspace. The main
 * checkout matches on its id alone: its branch is whatever is checked out
 * right now, and an agent that runs `git checkout` there must not hide that
 * checkout's conversations, itself included. A worktree also matches on its
 * branch, because a reused worktree id can hold a different branch.
 */
export function conversationInWorkspace(props: {
  conversation: {
    workspaceId?: string
    workspaceBranch?: string
    typeId: string
    title?: string
  }
  workspace: { id: string; branch: string | null }
}): boolean {
  const { conversation, workspace } = props
  if (!conversation.workspaceId)
    return (
      workspace.id === 'main' ||
      conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID ||
      (conversation.typeId === 'task' && conversation.title === 'Project setup')
    )
  if (conversation.workspaceId !== workspace.id) return false
  if (workspace.id === 'main') return true
  return (conversation.workspaceBranch ?? null) === workspace.branch
}
