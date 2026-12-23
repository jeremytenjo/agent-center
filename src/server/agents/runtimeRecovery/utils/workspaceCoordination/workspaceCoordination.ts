import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { isAgentCenterError } from '../../../../../core/errors/AgentCenterError'
import {
  listRuns,
  openHandoffStore,
} from '../../../../../modules/handoffs/core/handoffWork/handoffWork'
import type { AgentConversation } from '../../../../../schemas/agentType.schema'

export type QueuedWorkspaceTurn = {
  id: string
  conversationId: string
  workspaceKey: string
  message: string
  attachments?: { name: string; data: string }[]
  queuedAt: string
  reason: string
}

export type WorkspaceBlocker =
  | { blocked: false }
  | {
      blocked: true
      reason: string
      byHandoff: boolean
      byConversationId: string
    }

const QUEUE_FILE = 'workspace-queue.json'
const MAX_QUEUED_TURNS = 100

const queuePathFor = (root: string): string =>
  join(root, '.agent-center', 'agent-runtime', QUEUE_FILE)

const canonicalPath = (target: string): string => {
  try {
    return realpathSync(target)
  } catch {
    return resolve(target)
  }
}

/**
 * Resolves the canonical filesystem workspace key a conversation executes in.
 * Conversations with their own worktree get an isolated key; shared-checkout
 * conversations (or non-git repos where worktrees fall back to root) share the
 * canonical repository root key.
 */
export function canonicalWorkspaceKey(props: {
  root: string
  conversation: Pick<AgentConversation, 'id' | 'agentWorktree'>
}): { workspaceKey: string; shared: boolean } {
  const canonicalRoot = canonicalPath(props.root)
  const hasGit = existsSync(join(props.root, '.git'))
  if (props.conversation.agentWorktree !== false && hasGit) {
    const worktreePath = join(
      canonicalRoot,
      '.agent-center',
      'worktrees',
      'conversations',
      props.conversation.id,
    )
    return { workspaceKey: canonicalPath(worktreePath), shared: false }
  }
  return { workspaceKey: canonicalRoot, shared: true }
}

/** Canonical key for a prospective new conversation based on project worktree config. */
export function prospectiveWorkspaceKey(props: {
  root: string
  conversationId: string
  usesWorktree: boolean
}): { workspaceKey: string; shared: boolean } {
  return canonicalWorkspaceKey({
    root: props.root,
    conversation: { id: props.conversationId, agentWorktree: props.usesWorktree },
  })
}

async function readConversationSafe(props: {
  root: string
  conversationId: string
}): Promise<AgentConversation | null> {
  try {
    return await getAgentConversation({ root: props.root, id: props.conversationId })
  } catch (error) {
    if (isAgentCenterError(error)) return null
    throw error
  }
}

export async function readWorkspaceQueue(props: {
  root: string
}): Promise<{ entries: QueuedWorkspaceTurn[] }> {
  try {
    const raw = await readFile(queuePathFor(props.root), 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return { entries: [] }
    const entries = parsed.filter(
      (item): item is QueuedWorkspaceTurn =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as QueuedWorkspaceTurn).id === 'string' &&
        typeof (item as QueuedWorkspaceTurn).conversationId === 'string' &&
        typeof (item as QueuedWorkspaceTurn).workspaceKey === 'string' &&
        typeof (item as QueuedWorkspaceTurn).message === 'string',
    )
    return { entries }
  } catch {
    return { entries: [] }
  }
}

async function writeWorkspaceQueue(props: {
  root: string
  entries: QueuedWorkspaceTurn[]
}): Promise<void> {
  const target = queuePathFor(props.root)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temp, JSON.stringify(props.entries.slice(-MAX_QUEUED_TURNS), null, 2), {
    mode: 0o600,
  })
  await rename(temp, target)
}

export async function enqueueWorkspaceTurn(props: {
  root: string
  entry: Omit<QueuedWorkspaceTurn, 'id' | 'queuedAt'>
}): Promise<{ queued: QueuedWorkspaceTurn; count: number }> {
  const { entries } = await readWorkspaceQueue({ root: props.root })
  const queued: QueuedWorkspaceTurn = {
    ...props.entry,
    id: randomUUID(),
    queuedAt: new Date().toISOString(),
  }
  const next = [...entries, queued]
  await writeWorkspaceQueue({ root: props.root, entries: next })
  return {
    queued,
    count: next.filter((item) => item.conversationId === props.entry.conversationId)
      .length,
  }
}

export async function removeQueuedTurnsForConversation(props: {
  root: string
  conversationId: string
}): Promise<{ removed: number }> {
  const { entries } = await readWorkspaceQueue({ root: props.root })
  const next = entries.filter((item) => item.conversationId !== props.conversationId)
  const removed = entries.length - next.length
  if (removed > 0) await writeWorkspaceQueue({ root: props.root, entries: next })
  return { removed }
}

export async function waitingInfoForConversation(props: {
  root: string
  conversationId: string
}): Promise<{ waitingReason: string | null; queuedCount: number }> {
  const { entries } = await readWorkspaceQueue({ root: props.root })
  const mine = entries.filter((item) => item.conversationId === props.conversationId)
  return {
    waitingReason: mine[0]?.reason ?? null,
    queuedCount: mine.length,
  }
}

/** Implementation conversations whose running run waits for this Manager's answer or the user's decision. */
function waitingOnManager(props: {
  store: Awaited<ReturnType<typeof openHandoffStore>>['store']
  managerConversationId: string
  active: Set<string>
}): { waitingOn: Set<string> } {
  const rows = props.store.database
    .prepare(
      `SELECT c.implementation_conversation_id AS id, c.source FROM handoff_clarifications AS c
       JOIN handoff_runs AS r ON r.id = c.run_id AND r.status = 'running'
       WHERE c.project_id = ? AND c.manager_conversation_id = ? AND c.status IN ('awaiting_manager', 'awaiting_user')`,
    )
    .all(props.store.projectId, props.managerConversationId) as {
    id: string
    source: string
  }[]
  // Only an implementation whose turn has ended is exempt. A live turn blocked
  // on a provider question, or an agent that asked through its tool and kept
  // working, may still have background commands or parallel tools writing in
  // the checkout; a waiting label does not prove otherwise. A live provider
  // question in a shared checkout stays with the user instead (see the
  // coordinator's clarification steps), so neither side deadlocks.
  return {
    waitingOn: new Set(
      rows.filter((row) => !props.active.has(row.id)).map((row) => row.id),
    ),
  }
}

/**
 * Checks whether another active execution (handoff run or manual conversation)
 * currently owns the same canonical workspace key.
 */
export async function findWorkspaceBlocker(props: {
  root: string
  targetWorkspaceKey: string
  excludeConversationId?: string
  excludeHandoffId?: string
  activeConversationIds: string[]
  uncertainConversationIds?: string[]
}): Promise<{ blocker: WorkspaceBlocker }> {
  const { store } = await openHandoffStore({ root: props.root })
  const activeRuns = [
    ...listRuns({ store, status: 'running' }).runs,
    ...listRuns({ store, status: 'reserved' }).runs,
  ]
  const handoffConversationIds = new Set(
    activeRuns
      .filter((run) => run.handoffId !== props.excludeHandoffId)
      .map((run) => run.destinationConversationId),
  )
  // An implementation that ended its turn to wait for its own Manager's answer
  // holds nothing that can write. It does not block that Manager, or the
  // Manager could never answer; it still blocks everyone else, and its answer
  // is delivered only once the Manager's turn has released the workspace.
  const { waitingOn } = props.excludeConversationId
    ? waitingOnManager({
        store,
        managerConversationId: props.excludeConversationId,
        active: new Set(props.activeConversationIds),
      })
    : { waitingOn: new Set<string>() }
  const uncertain = new Set(props.uncertainConversationIds ?? [])

  const candidates = Array.from(
    new Set([
      ...handoffConversationIds,
      ...props.activeConversationIds,
      ...(props.uncertainConversationIds ?? []),
    ]),
  ).filter(
    (id) =>
      id !== props.excludeConversationId && !(waitingOn.has(id) && !uncertain.has(id)),
  )

  const uncertainSet = new Set(props.uncertainConversationIds ?? [])
  const loaded = await Promise.all(
    candidates.map(async (id) => ({
      id,
      conversation: await readConversationSafe({ root: props.root, conversationId: id }),
    })),
  )

  const matched = loaded.find((item) => {
    if (!item.conversation) return false
    const { workspaceKey } = canonicalWorkspaceKey({
      root: props.root,
      conversation: item.conversation,
    })
    return workspaceKey === props.targetWorkspaceKey
  })

  if (!matched) return { blocker: { blocked: false } }

  if (uncertainSet.has(matched.id)) {
    return {
      blocker: {
        blocked: true,
        byHandoff: handoffConversationIds.has(matched.id),
        byConversationId: matched.id,
        reason: 'Another runtime process may still be using the shared project checkout.',
      },
    }
  }
  const byHandoff = handoffConversationIds.has(matched.id)
  return {
    blocker: {
      blocked: true,
      byHandoff,
      byConversationId: matched.id,
      reason: byHandoff
        ? 'Another handoff is running in the shared project checkout.'
        : 'Another agent conversation is using the shared project checkout.',
    },
  }
}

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
      const { entries } = await readWorkspaceQueue({ root: props.root })
      if (entries.length === 0) return

      const remaining: QueuedWorkspaceTurn[] = []
      const startedWorkspaces = new Set<string>()
      // Turns leave a workspace's queue in the order they were sent. The checks
      // below are awaited one entry at a time while other turns finish, so a
      // later entry can find the checkout free after an earlier one was told to
      // wait; once an entry waits, everything behind it for that workspace waits.
      const waitingWorkspaces = new Set<string>()
      const keep = (entry: QueuedWorkspaceTurn): void => {
        remaining.push(entry)
        waitingWorkspaces.add(entry.workspaceKey)
      }
      let changed = false

      const processNext = async (index: number): Promise<void> => {
        if (index >= entries.length) return
        const entry = entries[index]!
        const conversation = await readConversationSafe({
          root: props.root,
          conversationId: entry.conversationId,
        })
        // Drop queued turns for deleted or archived conversations so they never leave locks.
        if (!conversation || conversation.archivedAt) {
          changed = true
          await processNext(index + 1)
          return
        }
        const { workspaceKey } = canonicalWorkspaceKey({
          root: props.root,
          conversation,
        })
        if (
          startedWorkspaces.has(workspaceKey) ||
          waitingWorkspaces.has(workspaceKey) ||
          props.isConversationBusy(entry.conversationId)
        ) {
          keep({ ...entry, workspaceKey })
          await processNext(index + 1)
          return
        }
        const started = await props.withLock(`workspace/${workspaceKey}`, async () => {
          const check = await checkWorkspace({ conversationId: entry.conversationId })
          if (check.busy) {
            if (check.reason && check.reason !== entry.reason) {
              changed = true
              keep({ ...entry, workspaceKey, reason: check.reason })
            } else {
              keep({ ...entry, workspaceKey })
            }
            return false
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
            startedWorkspaces.add(workspaceKey)
            changed = true
          })
          return true
        })
        if (!started) {
          // already pushed to remaining
        }
        await processNext(index + 1)
      }

      await processNext(0)
      if (changed) {
        // Keep turns queued while this pass ran; they were not in its snapshot.
        const seen = new Set(entries.map((entry) => entry.id))
        const arrived = (await readWorkspaceQueue({ root: props.root })).entries.filter(
          (entry) => !seen.has(entry.id),
        )
        await writeWorkspaceQueue({
          root: props.root,
          entries: [...remaining, ...arrived],
        })
        props.onQueueDrained?.()
      }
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
