import { projectDataDirectory } from '../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { runGit } from '../../../../../core/git/runGit/runGit'
import type { AgentConversation } from '../../../../../schemas/agentType.schema'
import { saveHandoffRunSnapshot } from '../../../core/handoffRunSnapshots/handoffRunSnapshots'

/** Resolves the filesystem directory where a conversation executes. */
export function resolveConversationWorkspaceDir(props: {
  root: string
  conversation: Pick<AgentConversation, 'id' | 'agentWorktree'> | null
}): { directory: string; worktree: boolean } {
  if (props.conversation && props.conversation.agentWorktree !== false) {
    const worktreePath = join(
      projectDataDirectory({ root: props.root }),
      'worktrees',
      'conversations',
      props.conversation.id,
    )
    if (existsSync(worktreePath)) return { directory: worktreePath, worktree: true }
  }
  return { directory: props.root, worktree: false }
}

/** Reads the current Git HEAD commit SHA in the conversation's workspace, or null if unavailable. */
export async function readHeadCommitSha(props: {
  root: string
  conversation: Pick<AgentConversation, 'id' | 'agentWorktree'> | null
}): Promise<{ sha: string | null }> {
  const { directory } = resolveConversationWorkspaceDir(props)
  try {
    const result = await runGit({
      root: directory,
      args: ['rev-parse', '--verify', 'HEAD'],
    })
    const sha = result.stdout.trim()
    return { sha: result.ok && /^[0-9a-f]{7,64}$/i.test(sha) ? sha : null }
  } catch {
    return { sha: null }
  }
}

/** Captures a bounded activity snapshot when the runtime exposes live activities. */
export async function captureRunSnapshot(props: {
  root: string
  runId: string
  conversationId: string
  activities?: Record<string, unknown>[]
  runtimeError?: string | null
}): Promise<void> {
  if (!props.activities || props.activities.length === 0) return
  await saveHandoffRunSnapshot({
    root: props.root,
    runId: props.runId,
    conversationId: props.conversationId,
    activities: props.activities,
    runtimeError: props.runtimeError ?? null,
  }).catch(() => undefined)
}
