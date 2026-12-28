import { projectDataDirectory } from '../../../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { existsSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { getAgentConversation } from '../../../../../../../core/agents/agentConversations/agentConversations'
import { isAgentCenterError } from '../../../../../../../core/errors/AgentCenterError'
import {
  listRuns,
  openHandoffStore,
} from '../../../../../../../modules/handoffs/core/handoffWork/handoffWork'
import type { AgentConversation } from '../../../../../../../schemas/agentType.schema'

export type WorkspaceBlocker =
  | { blocked: false }
  | {
      blocked: true
      reason: string
      byHandoff: boolean
      byConversationId: string
    }

export const canonicalPath = (target: string): string => {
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
      projectDataDirectory({ root: canonicalRoot }),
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

export async function readConversationSafe(props: {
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
