import type {
  HandoffArtifactFile,
  HandoffRunArtifacts,
} from '../../../../../schemas/handoffView.schema'
import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { resolveConversationWorkspaceDir } from '../../handoffCoordinator/utils/runCorrelation'
import { existsSync, realpathSync } from 'node:fs'
import { projectWorkspaceId } from '../../../../../core/repositories/listProjectWorkspaces/listProjectWorkspaces'
import { runGit } from '../../../../../core/git/runGit/runGit'

export const normalizeChangeType = (
  kind: string | undefined,
): HandoffArtifactFile['changeType'] => {
  const lower = (kind ?? '').toLowerCase()
  if (
    lower.startsWith('add') ||
    lower === 'a' ||
    lower === 'create' ||
    lower === 'created'
  )
    return 'added'
  if (
    lower.startsWith('del') ||
    lower === 'd' ||
    lower === 'remove' ||
    lower === 'removed'
  )
    return 'deleted'
  if (lower.startsWith('ren') || lower.startsWith('r')) return 'renamed'
  if (lower.startsWith('mod') || lower === 'm' || lower === 'edit' || lower === 'update')
    return 'modified'
  return 'unknown'
}

/** Resolves the workspace metadata and safe directory for a handoff run. */
export async function resolveRunWorkspace(props: {
  root: string
  conversation: Awaited<ReturnType<typeof getAgentConversation>> | null
  workspaceBranch: string | null
}): Promise<{
  directory: string | null
  workspace: HandoffRunArtifacts['workspace']
}> {
  if (!props.conversation) {
    return {
      directory: null,
      workspace: {
        kind: 'unavailable',
        workspaceId: null,
        branch: props.workspaceBranch,
        exists: false,
        label: 'Implementation conversation unavailable',
      },
    }
  }
  const { directory, worktree } = resolveConversationWorkspaceDir({
    root: props.root,
    conversation: props.conversation,
  })
  const exists = existsSync(directory)
  let workspaceId: string | null = null
  if (exists) {
    try {
      workspaceId = projectWorkspaceId({
        path: realpathSync(directory),
        main: !worktree,
      })
    } catch {
      workspaceId = worktree ? null : 'main'
    }
  }
  return {
    directory: exists ? directory : null,
    workspace: {
      kind: !exists ? 'unavailable' : worktree ? 'worktree' : 'shared',
      workspaceId,
      branch: props.workspaceBranch ?? props.conversation.workspaceBranch ?? null,
      exists,
      label: !exists
        ? 'Worktree no longer exists on disk'
        : worktree
          ? `Isolated worktree (${props.workspaceBranch ?? props.conversation.workspaceBranch ?? 'worktree'})`
          : 'Shared project checkout',
    },
  }
}

export async function readCommitRangeSummary(props: {
  directory: string
  baseSha: string
  headSha: string
}): Promise<
  Map<
    string,
    {
      changeType: HandoffArtifactFile['changeType']
      addedLines: number | null
      removedLines: number | null
    }
  >
> {
  const map = new Map<
    string,
    {
      changeType: HandoffArtifactFile['changeType']
      addedLines: number | null
      removedLines: number | null
    }
  >()
  const [statusRes, numstatRes] = await Promise.all([
    runGit({
      root: props.directory,
      args: ['diff', '--name-status', `${props.baseSha}..${props.headSha}`],
    }),
    runGit({
      root: props.directory,
      args: ['diff', '--numstat', `${props.baseSha}..${props.headSha}`],
    }),
  ])
  if (!statusRes.ok) return map
  statusRes.stdout
    .split('\n')
    .filter(Boolean)
    .forEach((line) => {
      const parts = line.split('\t')
      const status = parts[0] ?? ''
      const filePath = parts.at(-1)?.trim()
      if (!filePath) return
      map.set(filePath, {
        changeType: normalizeChangeType(status),
        addedLines: null,
        removedLines: null,
      })
    })
  if (numstatRes.ok) {
    numstatRes.stdout
      .split('\n')
      .filter(Boolean)
      .forEach((line) => {
        const [addedRaw, removedRaw, ...pathParts] = line.split('\t')
        const filePath = pathParts.at(-1)?.trim()
        if (!filePath) return
        const existing = map.get(filePath)
        if (!existing) return
        const added = /^\d+$/.test(addedRaw ?? '') ? Number(addedRaw) : null
        const removed = /^\d+$/.test(removedRaw ?? '') ? Number(removedRaw) : null
        existing.addedLines = added
        existing.removedLines = removed
      })
  }
  return map
}

export const MAX_DIFF_CHARS = 250_000

export const SHA_RE = /^[0-9a-f]{7,64}$/i
