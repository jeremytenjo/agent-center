import {
  canonicalWorkspaceKey,
  findWorkspaceBlocker,
  prospectiveWorkspaceKey,
  readConversationSafe,
} from '../workspaceBlocker/workspaceBlocker'

export type WorkspaceCheckArgs = {
  conversationId?: string
  usesWorktree?: boolean
  excludeHandoffId?: string
}

export type WorkspaceCheck = {
  busy: boolean
  reason?: string
  /** The conversation holding the workspace, when it is busy. */
  blockedByConversationId?: string
  workspaceKey: string
}

/** Whether another execution currently owns the workspace a conversation runs in. */
export async function checkWorkspaceFor(props: {
  root: string
  activeConversationIds: () => string[]
  isOwnershipUncertain: (conversationId: string) => Promise<boolean>
  args: WorkspaceCheckArgs
}): Promise<WorkspaceCheck> {
  const { args } = props
  const conversation = args.conversationId
    ? await readConversationSafe({
        root: props.root,
        conversationId: args.conversationId,
      })
    : null
  const { workspaceKey } = conversation
    ? canonicalWorkspaceKey({ root: props.root, conversation })
    : prospectiveWorkspaceKey({
        root: props.root,
        conversationId: args.conversationId ?? 'prospective',
        usesWorktree: args.usesWorktree ?? false,
      })
  const activeIds = props.activeConversationIds()
  const uncertainChecks = await Promise.all(
    activeIds.map(async (id) => ({
      id,
      uncertain: await props.isOwnershipUncertain(id).catch(() => false),
    })),
  )
  const { blocker } = await findWorkspaceBlocker({
    root: props.root,
    targetWorkspaceKey: workspaceKey,
    excludeConversationId: args.conversationId,
    excludeHandoffId: args.excludeHandoffId,
    activeConversationIds: activeIds,
    uncertainConversationIds: uncertainChecks
      .filter((item) => item.uncertain)
      .map((item) => item.id),
  })
  return blocker.blocked
    ? {
        busy: true,
        reason: blocker.reason,
        blockedByConversationId: blocker.byConversationId,
        workspaceKey,
      }
    : { busy: false, workspaceKey }
}
