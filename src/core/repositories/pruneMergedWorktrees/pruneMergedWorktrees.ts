import {
  inspectAgentWorktree,
  removeAgentWorktree,
} from '../../agents/agentWorktrees/agentWorktrees'
import { markFeatureAgentWorktreePruned } from '../../agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { readFeatureAgents } from '../../agents/featureAgents/featureAgentStore/featureAgentStore'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { listFeatures } from '../../features/listFeatures/listFeatures'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'

export type BranchPruneOutcome = 'removed' | 'would_remove' | 'kept'

export type BranchPruneEntry = {
  featureId: string
  agentId: string
  branch: string
  outcome: BranchPruneOutcome
  reason: string
}

/**
 * Removes feature-agent worktrees and branches only for features whose merge
 * gate already reports every verified revision on local main. Branches are kept
 * while a feature is awaiting merge, and any worktree with uncommitted changes
 * or a branch outside main is kept with the reason reported.
 */
export async function pruneMergedWorktrees(props: {
  root: string
  featureId?: string
  agentId?: string
  dryRun?: boolean
}): Promise<{ entries: BranchPruneEntry[] }> {
  const listing = await listFeatures({ root: props.root })
  const summaries = props.featureId
    ? listing.features.filter((feature) => feature.id === props.featureId)
    : listing.features
  if (props.featureId && summaries.length === 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.featureNotFound,
      message: `Feature ${props.featureId} does not exist.`,
      details: { featureId: props.featureId },
    })
  }
  const perFeature = await Promise.all(
    summaries.map(async (summary): Promise<BranchPruneEntry[]> => {
      const bundle = await loadFeatureBundle({ root: props.root, featureId: summary.id })
      const agents = readFeatureAgents({ state: bundle.state }).agents.filter(
        (agent) =>
          Boolean(agent.worktreeBranch) && (!props.agentId || agent.id === props.agentId),
      )
      if (agents.length === 0) return []
      if (summary.merge.status !== 'merged') {
        return agents.map((agent) => ({
          featureId: summary.id,
          agentId: agent.id,
          branch: agent.worktreeBranch as string,
          outcome: 'kept',
          reason: summary.merge.reason,
        }))
      }
      return Promise.all(
        agents.map(async (agent): Promise<BranchPruneEntry> => {
          const branch = agent.worktreeBranch as string
          const base = { featureId: summary.id, agentId: agent.id, branch }
          if (props.dryRun) {
            const inspection = await inspectAgentWorktree({
              root: props.root,
              featureId: summary.id,
              agentId: agent.id,
              branch,
            })
            if (!inspection.exists)
              return {
                ...base,
                outcome: 'kept',
                reason: 'No worktree is registered for this agent.',
              }
            if (inspection.dirty)
              return {
                ...base,
                outcome: 'kept',
                reason: 'The worktree has uncommitted changes.',
              }
            if (inspection.branchExists && !inspection.branchMerged)
              return {
                ...base,
                outcome: 'kept',
                reason: `Branch ${branch} is not merged into main.`,
              }
            return {
              ...base,
              outcome: 'would_remove',
              reason: 'The feature is merged and the worktree is clean.',
            }
          }
          try {
            const result = await removeAgentWorktree({
              root: props.root,
              featureId: summary.id,
              agentId: agent.id,
              branch,
            })
            if (!result.removed)
              return {
                ...base,
                outcome: 'kept',
                reason: 'No worktree is registered for this agent.',
              }
            await markFeatureAgentWorktreePruned({
              root: props.root,
              featureId: summary.id,
              agentId: agent.id,
            })
            return {
              ...base,
              outcome: 'removed',
              reason: result.branchRemoved
                ? 'Removed the worktree and its merged branch; the agent now runs at the repository root and the workspace is not recreated.'
                : 'Removed the worktree; the branch was already gone and the workspace is not recreated.',
            }
          } catch (error) {
            return {
              ...base,
              outcome: 'kept',
              reason: error instanceof Error ? error.message : String(error),
            }
          }
        }),
      )
    }),
  )
  return {
    entries: perFeature
      .flat()
      .sort((left, right) =>
        `${left.featureId}:${left.agentId}`.localeCompare(
          `${right.featureId}:${right.agentId}`,
        ),
      ),
  }
}
