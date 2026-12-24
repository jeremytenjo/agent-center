import {
  enqueueWorkspaceTurn,
  removeQueuedTurnsForConversation,
  waitingInfoForConversation,
} from './utils/workspaceQueue/workspaceQueue'
import { drainWorkspaceQueue } from './utils/drainWorkspaceQueue/drainWorkspaceQueue'
import {
  canonicalPath,
  canonicalWorkspaceKey,
  findWorkspaceBlocker,
  prospectiveWorkspaceKey,
  readConversationSafe,
} from './utils/workspaceBlocker/workspaceBlocker'

/**
 * Coordinates shared-workspace safety inside the runtime supervisor across both
 * manually initiated conversations and autonomous handoff runs.
 */
export function createWorkspaceCoordinator(props: {
  root: string
  withLock: <T>(key: string, action: () => Promise<T>) => Promise<T>
  activeConversationIds: () => string[]
  isConversationBusy: (conversationId: string) => boolean
  isOwnershipUncertain: (conversationId: string) => Promise<boolean>
  startTurn: (args: {
    conversationId: string
    message: string
    attachments?: { name: string; data: string }[]
  }) => Promise<{ delivered: boolean }>
  onQueueDrained?: () => void
  /** Runs after a turn is held, so the conversation can be named from it. */
  onTurnQueued?: (args: {
    conversationId: string
    message: string
    attachments?: { name: string; data: string }[]
  }) => Promise<void>
}) {
  let draining = false

  const checkWorkspace = async (args: {
    conversationId?: string
    usesWorktree?: boolean
    excludeHandoffId?: string
  }): Promise<{ busy: boolean; reason?: string; workspaceKey: string }> => {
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
      ? { busy: true, reason: blocker.reason, workspaceKey }
      : { busy: false, workspaceKey }
  }

  const sendOrQueue = async (args: {
    conversationId: string
    message: string
    attachments?: { name: string; data: string }[]
  }): Promise<{
    delivered: boolean
    queued?: boolean
    waitingReason?: string
  }> => {
    const conversation = await readConversationSafe({
      root: props.root,
      conversationId: args.conversationId,
    })
    const { workspaceKey } = conversation
      ? canonicalWorkspaceKey({ root: props.root, conversation })
      : { workspaceKey: canonicalPath(props.root) }

    return props.withLock(`workspace/${workspaceKey}`, async () => {
      const check = await checkWorkspace({ conversationId: args.conversationId })
      if (check.busy) {
        const reason =
          check.reason ?? 'Another agent is using the shared project checkout.'
        await enqueueWorkspaceTurn({
          root: props.root,
          entry: {
            conversationId: args.conversationId,
            workspaceKey,
            message: args.message,
            ...(args.attachments ? { attachments: args.attachments } : {}),
            reason,
          },
        })
        await props.onTurnQueued?.(args).catch(() => undefined)
        return { delivered: false, queued: true, waitingReason: reason }
      }
      return props.startTurn(args)
    })
  }

  const drainQueue = async (): Promise<void> => {
    if (draining) return
    draining = true
    try {
      await drainWorkspaceQueue({
        root: props.root,
        withLock: props.withLock,
        isConversationBusy: props.isConversationBusy,
        startTurn: props.startTurn,
        checkWorkspace,
        onQueueDrained: props.onQueueDrained,
      })
    } finally {
      draining = false
    }
  }

  /**
   * Whether two conversations execute in the same effective workspace. An
   * unknown conversation counts as sharing, which is the safe answer.
   */
  const sharesWorkspace = async (args: {
    conversationId: string
    otherConversationId: string
  }): Promise<boolean> => {
    const keyOf = async (conversationId: string) => {
      const conversation = await readConversationSafe({
        root: props.root,
        conversationId,
      })
      return conversation
        ? canonicalWorkspaceKey({ root: props.root, conversation }).workspaceKey
        : null
    }
    const [left, right] = await Promise.all([
      keyOf(args.conversationId),
      keyOf(args.otherConversationId),
    ])
    return left === null || right === null || left === right
  }

  return {
    checkWorkspace,
    sharesWorkspace,
    sendOrQueue,
    drainQueue,
    waitingFor: (conversationId: string) =>
      waitingInfoForConversation({ root: props.root, conversationId }),
    onConversationRetired: async (conversationId: string) => {
      await removeQueuedTurnsForConversation({ root: props.root, conversationId })
      void drainQueue()
    },
  }
}
