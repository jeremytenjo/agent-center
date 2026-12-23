import type { HandoffRunDiff } from '../../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../../core/handoffViews/handoffViews'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { resolveSafeWorkspaceFile } from '../artifactSecurity'
import { attributeRunMessages } from '../runAttribution'
import { runGit } from '../../../../../core/git/runGit/runGit'
import { MAX_DIFF_CHARS, SHA_RE } from '../runWorkspace/runWorkspace'
import { resolveRunWorkspace } from '../runWorkspace/runWorkspace'

/** Lazy-loads a single file's diff for a run from the requested authoritative source. */
export async function buildRunFileDiff(props: {
  root: string
  handoffId: string
  runId: string
  path: string
  source: 'turn_diff' | 'commit_range' | 'current_worktree'
}): Promise<{ diff: HandoffRunDiff }> {
  const view = await getHandoffView({ root: props.root, handoffId: props.handoffId })
  const run = view.runs.find((item) => item.id === props.runId)
  if (!run)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'This execution attempt does not exist on this handoff.',
    })
  const conversation = await getAgentConversation({
    root: props.root,
    id: run.destinationConversationId,
  }).catch(() => null)
  const { directory } = await resolveRunWorkspace({
    root: props.root,
    conversation,
    workspaceBranch: run.workspaceBranch,
  })
  if (directory) {
    const safe = resolveSafeWorkspaceFile({
      workspaceDir: directory,
      rawPath: props.path,
    })
    if (!safe.ok)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: safe.message,
      })
  } else if (props.path.includes('..') || props.path.startsWith('/')) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Invalid file path.',
    })
  }

  if (props.source === 'turn_diff') {
    const attributed = attributeRunMessages({ conversation, run })
    const entry = attributed.changesByPath.get(props.path)
    const raw = entry?.diff ?? ''
    const truncated = raw.length > MAX_DIFF_CHARS
    return {
      diff: {
        runId: run.id,
        path: props.path,
        source: 'turn_diff',
        label: 'Execution-attributed turn diff recorded by Agent Center',
        isCurrentWorktree: false,
        diff: truncated ? raw.slice(0, MAX_DIFF_CHARS) : raw,
        truncated,
        unavailableReason: raw
          ? null
          : 'No recorded turn diff is available for this file.',
      },
    }
  }

  if (!directory) {
    return {
      diff: {
        runId: run.id,
        path: props.path,
        source: props.source,
        label: 'Workspace unavailable',
        isCurrentWorktree: props.source === 'current_worktree',
        diff: '',
        truncated: false,
        unavailableReason: 'The implementation workspace is no longer available on disk.',
      },
    }
  }

  if (props.source === 'commit_range') {
    if (
      !run.baseCommitSha ||
      !run.headCommitSha ||
      !SHA_RE.test(run.baseCommitSha) ||
      !SHA_RE.test(run.headCommitSha)
    ) {
      return {
        diff: {
          runId: run.id,
          path: props.path,
          source: 'commit_range',
          label: 'Git commit range unavailable',
          isCurrentWorktree: false,
          diff: '',
          truncated: false,
          unavailableReason: 'Base and head commit SHAs were not recorded for this run.',
        },
      }
    }
    const res = await runGit({
      root: directory,
      args: ['diff', `${run.baseCommitSha}..${run.headCommitSha}`, '--', props.path],
      trim: false,
    })
    const raw = res.ok ? res.stdout : ''
    const truncated = raw.length > MAX_DIFF_CHARS
    return {
      diff: {
        runId: run.id,
        path: props.path,
        source: 'commit_range',
        label: `Git commit range ${run.baseCommitSha.slice(0, 7)}..${run.headCommitSha.slice(0, 7)}`,
        isCurrentWorktree: false,
        diff: truncated ? raw.slice(0, MAX_DIFF_CHARS) : raw,
        truncated,
        unavailableReason: raw ? null : 'No commit-range diff found for this file.',
      },
    }
  }

  // Explicitly labeled current worktree diff (may contain changes from other work).
  const res = await runGit({
    root: directory,
    args: ['diff', 'HEAD', '--', props.path],
    trim: false,
  })
  const raw = res.ok ? res.stdout : ''
  const truncated = raw.length > MAX_DIFF_CHARS
  return {
    diff: {
      runId: run.id,
      path: props.path,
      source: 'current_worktree',
      label: 'Current worktree diff (may include changes outside this attempt)',
      isCurrentWorktree: true,
      diff: truncated ? raw.slice(0, MAX_DIFF_CHARS) : raw,
      truncated,
      unavailableReason: raw
        ? null
        : 'No uncommitted changes in the current worktree for this file.',
    },
  }
}
