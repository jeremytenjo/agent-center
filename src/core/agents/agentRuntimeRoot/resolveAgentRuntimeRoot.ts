import type { FeatureAgent } from '../../../schemas/state.schema'
import { readWorkspaceSettings } from '../../repositories/workspaceSettings/workspaceSettings'
import { ensureAgentWorktree } from '../agentWorktrees/agentWorktrees'
import { setFeatureAgentWorktree } from '../featureAgents/featureAgents'
import { ensureFeatureWorktree } from '../../features/featureWorktrees/featureWorktrees'

/**
 * Chooses where an agent runs. A feature owns one branch and checkout, so its
 * agents share that checkout by default; the workspace setting opts each agent
 * into its own branch off the feature branch instead.
 *
 * A pruned workspace (a merged feature whose worktree was cleaned up) stays
 * pruned: the agent runs at the repository root instead of silently recreating
 * the worktree. Existing sessions without a workspace are assigned one while
 * keeping their session identifiers.
 */
export async function resolveAgentRuntimeRoot(props: {
  root: string
  featureId: string
  agent: FeatureAgent
}): Promise<{ root: string; agent: FeatureAgent }> {
  if (props.agent.worktreePrunedAt) return { root: props.root, agent: props.agent }
  if (props.agent.worktreeBranch) {
    const worktree = await ensureAgentWorktree({
      root: props.root,
      featureId: props.featureId,
      agentId: props.agent.id,
      branch: props.agent.worktreeBranch,
    })
    return worktree.isolated
      ? { root: worktree.path, agent: props.agent }
      : { root: props.root, agent: props.agent }
  }

  const settings = await readWorkspaceSettings({ root: props.root })
  if (settings.agentWorktrees) {
    // Keep the per-agent branch stacked on the feature branch so the feature
    // still has a single place its work accumulates.
    const feature = await ensureFeatureWorktree({
      root: props.root,
      featureId: props.featureId,
    }).catch(() => null)
    const worktree = await ensureAgentWorktree({
      root: props.root,
      featureId: props.featureId,
      agentId: props.agent.id,
      ...(feature?.isolated ? { from: feature.branch } : {}),
    })
    if (!worktree.isolated || !worktree.branch)
      return { root: props.root, agent: props.agent }
    await setFeatureAgentWorktree({
      root: props.root,
      featureId: props.featureId,
      agentId: props.agent.id,
      worktreeBranch: worktree.branch,
    })
    return {
      root: worktree.path,
      agent: { ...props.agent, worktreeBranch: worktree.branch },
    }
  }

  const feature = await ensureFeatureWorktree({
    root: props.root,
    featureId: props.featureId,
  }).catch(() => null)
  if (feature?.isolated) return { root: feature.path, agent: props.agent }
  return { root: props.root, agent: props.agent }
}
