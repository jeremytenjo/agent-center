import {
  enqueueWorkspaceTurn,
  readWorkspaceQueue,
  removeQueuedTurnsForConversation,
  waitingInfoForConversation,
  writeWorkspaceQueue,
} from './utils/workspaceQueue/workspaceQueue'
import { drainWorkspaceQueue } from './utils/drainWorkspaceQueue/drainWorkspaceQueue'
import {
  canonicalPath,
  canonicalWorkspaceKey,
  readConversationSafe,
} from './utils/workspaceBlocker/workspaceBlocker'
import {
  checkWorkspaceFor,
  type WorkspaceCheckArgs,
} from './utils/checkWorkspace/checkWorkspace'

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

  const checkWorkspace = (args: WorkspaceCheckArgs) =>
    checkWorkspaceFor({
      root: props.root,
      activeConversationIds: props.activeConversationIds,
      isOwnershipUncertain: props.isOwnershipUncertain,
      args,
    })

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
            ...(check.blockedByConversationId
              ? { blockedByConversationId: check.blockedByConversationId }
              : {}),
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

  const continueQueued = (args: { conversationId: string }) =>
    continueQueuedTurn({
      root: props.root,
      conversationId: args.conversationId,
      withLock: props.withLock,
      isConversationBusy: props.isConversationBusy,
      startTurn: props.startTurn,
      onQueueDrained: props.onQueueDrained,
    })

  return {
    checkWorkspace,
    sharesWorkspace,
    sendOrQueue,
    continueQueued,
    drainQueue,
    waitingFor: (conversationId: string) =>
      waitingInfoForConversation({ root: props.root, conversationId }),
    onConversationRetired: async (conversationId: string) => {
      await removeQueuedTurnsForConversation({ root: props.root, conversationId })
      void drainQueue()
    },
  }
}

/** Starts the next queued turn for one conversation, bypassing the shared-checkout wait. */
async function continueQueuedTurn(props: {
  root: string
  conversationId: string
  withLock: <T>(key: string, action: () => Promise<T>) => Promise<T>
  isConversationBusy: (conversationId: string) => boolean
  startTurn: (args: {
    conversationId: string
    message: string
    attachments?: { name: string; data: string }[]
  }) => Promise<{ delivered: boolean }>
  onQueueDrained?: () => void
}): Promise<{ delivered: boolean }> {
  const conversation = await readConversationSafe({
    root: props.root,
    conversationId: props.conversationId,
  })
  const { workspaceKey } = conversation
    ? canonicalWorkspaceKey({ root: props.root, conversation })
    : { workspaceKey: canonicalPath(props.root) }

  return props.withLock(`workspace/${workspaceKey}`, async () => {
    if (props.isConversationBusy(props.conversationId)) return { delivered: false }
    const { entries } = await readWorkspaceQueue({ root: props.root })
    const entry = entries.find((item) => item.conversationId === props.conversationId)
    if (!entry) return { delivered: false }
    const result = await props.startTurn({
      conversationId: entry.conversationId,
      message: entry.message,
      ...(entry.attachments ? { attachments: entry.attachments } : {}),
    })
    const latest = (await readWorkspaceQueue({ root: props.root })).entries
    await writeWorkspaceQueue({
      root: props.root,
      entries: latest.filter((item) => item.id !== entry.id),
    })
    props.onQueueDrained?.()
    return result
  })
}
