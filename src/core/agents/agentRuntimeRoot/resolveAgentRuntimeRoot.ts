import type { FeatureAgent } from '../../../schemas/state.schema'
import { ensureAgentWorktree } from '../agentWorktrees/agentWorktrees'
import { setFeatureAgentWorktree } from '../featureAgents/featureAgents'

/**
 * Chooses where an agent runs. A pruned workspace (a merged feature whose
 * worktree was cleaned up) stays pruned: the agent runs at the repository root
 * instead of silently recreating the worktree. Existing sessions without a
 * workspace are assigned one while keeping their session identifiers.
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
  const worktree = await ensureAgentWorktree({
    root: props.root,
    featureId: props.featureId,
    agentId: props.agent.id,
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
