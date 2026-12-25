import {
  readWorkspaceQueue,
  writeWorkspaceQueue,
  type QueuedWorkspaceTurn,
} from '../workspaceQueue/workspaceQueue'
import {
  canonicalWorkspaceKey,
  readConversationSafe,
} from '../workspaceBlocker/workspaceBlocker'

type DrainProps = {
  root: string
  withLock: <T>(key: string, action: () => Promise<T>) => Promise<T>
  isConversationBusy: (conversationId: string) => boolean
  startTurn: (args: {
    conversationId: string
    message: string
    attachments?: { name: string; data: string }[]
  }) => Promise<{ delivered: boolean }>
  checkWorkspace: (args: {
    conversationId: string
  }) => Promise<{ busy: boolean; reason?: string; blockedByConversationId?: string }>
  onQueueDrained?: () => void
}

/**
 * One pass over the held turns: starts each turn whose workspace is free, in
 * the order they were sent, and rewrites the queue with the turns still waiting.
 */
export async function drainWorkspaceQueue(props: DrainProps): Promise<void> {
  const { entries } = await readWorkspaceQueue({ root: props.root })
  if (entries.length === 0) return
  const pass = {
    remaining: [] as QueuedWorkspaceTurn[],
    startedWorkspaces: new Set<string>(),
    // Turns leave a workspace's queue in the order they were sent. The checks
    // below are awaited one entry at a time while other turns finish, so a
    // later entry can find the checkout free after an earlier one was told to
    // wait; once an entry waits, everything behind it for that workspace waits.
    waitingWorkspaces: new Set<string>(),
    changed: false,
  }
  for (const entry of entries) await drainEntry({ ...props, entry, pass })
  if (!pass.changed) return
  // Keep turns queued while this pass ran; they were not in its snapshot.
  const seen = new Set(entries.map((entry) => entry.id))
  const arrived = (await readWorkspaceQueue({ root: props.root })).entries.filter(
    (entry) => !seen.has(entry.id),
  )
  await writeWorkspaceQueue({
    root: props.root,
    entries: [...pass.remaining, ...arrived],
  })
  props.onQueueDrained?.()
}

type DrainPass = {
  remaining: QueuedWorkspaceTurn[]
  startedWorkspaces: Set<string>
  waitingWorkspaces: Set<string>
  changed: boolean
}

async function drainEntry(
  props: DrainProps & { entry: QueuedWorkspaceTurn; pass: DrainPass },
): Promise<void> {
  const { entry, pass } = props
  const keep = (kept: QueuedWorkspaceTurn): void => {
    pass.remaining.push(kept)
    pass.waitingWorkspaces.add(kept.workspaceKey)
  }
  const conversation = await readConversationSafe({
    root: props.root,
    conversationId: entry.conversationId,
  })
  // Drop queued turns for deleted or archived conversations so they never leave locks.
  if (!conversation || conversation.archivedAt) {
    pass.changed = true
    return
  }
  const { workspaceKey } = canonicalWorkspaceKey({ root: props.root, conversation })
  if (
    pass.startedWorkspaces.has(workspaceKey) ||
    pass.waitingWorkspaces.has(workspaceKey) ||
    props.isConversationBusy(entry.conversationId)
  ) {
    keep({ ...entry, workspaceKey })
    return
  }
  await props.withLock(`workspace/${workspaceKey}`, async () => {
    const check = await props.checkWorkspace({ conversationId: entry.conversationId })
    if (check.busy) {
      const reason = check.reason ?? entry.reason
      const blockedBy = check.blockedByConversationId ?? entry.blockedByConversationId
      if (reason !== entry.reason || blockedBy !== entry.blockedByConversationId) {
        pass.changed = true
        keep({
          ...entry,
          workspaceKey,
          reason,
          ...(blockedBy ? { blockedByConversationId: blockedBy } : {}),
        })
      } else {
        keep({ ...entry, workspaceKey })
      }
      return
    }
    await props.withLock(`conversation/${entry.conversationId}`, async () => {
      if (props.isConversationBusy(entry.conversationId)) {
        keep({ ...entry, workspaceKey })
        return
      }
      await props.startTurn({
        conversationId: entry.conversationId,
        message: entry.message,
        ...(entry.attachments ? { attachments: entry.attachments } : {}),
      })
      pass.startedWorkspaces.add(workspaceKey)
      pass.changed = true
    })
  })
}
