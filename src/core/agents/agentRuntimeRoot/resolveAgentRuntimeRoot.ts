import type { FeatureAgent } from '../../../schemas/state.schema'
import { ensureAgentWorktree } from '../agentWorktrees/agentWorktrees'
import { ensureFeatureWorktree } from '../../features/featureWorktrees/featureWorktrees'

/**
 * Chooses where an agent runs. New agents share their feature's branch and
 * checkout. Previously assigned per-agent worktrees remain available so their
 * unmerged work is never moved or discarded implicitly.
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

  const feature = await ensureFeatureWorktree({
    root: props.root,
    featureId: props.featureId,
  })
  if (feature?.isolated) return { root: feature.path, agent: props.agent }
  return { root: props.root, agent: props.agent }
}
