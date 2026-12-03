import { featureIdSchema } from '../../../../schemas/ids'
import {
  externalWorktreeBranch,
  externalWorktreeList,
} from '../externalProjects/externalProjects'
import { loadFeatureBundle } from '../../../features/loadFeatureBundle/loadFeatureBundle'
import { featureAgentWorktreePath } from '../../../agents/agentWorktrees/agentWorktrees'
import {
  featureWorktreeBranch,
  featureWorktreePath,
} from '../../../features/featureWorktrees/featureWorktrees'

export async function verifyExternalWorktree(props: { root: string; worktree: string }) {
  const [{ branch }, { roots }] = await Promise.all([
    externalWorktreeBranch({ root: props.worktree }),
    externalWorktreeList({ root: props.root }),
  ])
  if (!roots.includes(props.worktree)) return {}
  const feature = featureIdSchema.safeParse(
    /^ac\/([^/]+)\/[^/]+$/.exec(branch ?? '')?.[1],
  )
  if (!feature.success) return {}
  const bundle = await loadFeatureBundle({
    root: props.root,
    featureId: feature.data,
  }).catch(() => undefined)
  if (!bundle) return {}
  const featureCheckout =
    branch === featureWorktreeBranch({ featureId: feature.data }) &&
    props.worktree === featureWorktreePath({ root: props.root, featureId: feature.data })
  const agentCheckout = bundle.state.featureAgents?.some(
    (agent) =>
      !agent.worktreePrunedAt &&
      agent.worktreeBranch === branch &&
      props.worktree ===
        featureAgentWorktreePath({
          root: props.root,
          featureId: feature.data,
          agentId: agent.id,
        }),
  )
  return { featureId: featureCheckout || agentCheckout ? feature.data : undefined }
}
