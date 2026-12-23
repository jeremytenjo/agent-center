import type { FeatureState } from '../../../schemas/state.schema'
import { setFeatureAgentArchived } from '../../agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { readFeatureAgents } from '../../agents/featureAgents/featureAgentStore/featureAgentStore'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { pruneMergedWorktrees } from '../../repositories/pruneMergedWorktrees/pruneMergedWorktrees'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { isFeatureArchived } from '../deriveFeatureStage/deriveFeatureStage'
import { loadFeatureBundle } from '../loadFeatureBundle/loadFeatureBundle'
import { inspectMergeGate } from '../mergeGate/mergeGate'

/**
 * Archives a merged feature: it refuses anything the merge gate cannot prove,
 * settles the feature agents, prunes merged workspaces, and records who, when,
 * and why. Archiving never happens on a status read.
 */
export async function archiveFeature(props: {
  root: string
  featureId: string
  by: string
  reason: string
  now?: string
}): Promise<{ state: FeatureState; status: 'archived' }> {
  const by = props.by.trim()
  const reason = props.reason.trim()
  if (!by)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'An archiving actor is required.',
    })
  if (!reason)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'An archive reason is required.',
    })
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  if (isFeatureArchived(bundle.state)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidTransition,
      message: `Feature ${props.featureId} is already archived.`,
    })
  }
  const gate = await inspectMergeGate({
    root: props.root,
    feature: bundle.feature,
    state: bundle.state,
    planVersion: bundle.planVersion,
  })
  if (gate.status !== 'merged') {
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: `Feature ${props.featureId} cannot be archived: ${gate.reason}`,
      details: { featureId: props.featureId, merge: gate.status },
    })
  }
  // Prune while the feature is still listed; archiving removes it from the default list.
  await pruneMergedWorktrees({ root: props.root, featureId: props.featureId })
  const agents = readFeatureAgents({ state: bundle.state }).agents.filter(
    (agent) => !agent.archivedAt,
  )
  await Promise.all(
    agents.map((agent) =>
      setFeatureAgentArchived({
        root: props.root,
        featureId: props.featureId,
        agentId: agent.id,
        archived: true,
      }),
    ),
  )
  const at = props.now ?? new Date().toISOString()
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.featureId,
    stateFile: bundle.stateFile,
    mutate: (state) => ({
      state: {
        ...state,
        archive: {
          archivedAt: at,
          archivedBy: by,
          archivedReason: reason,
          events: [
            ...(state.archive?.events ?? []),
            { at, actor: by, action: 'archived' as const, reason },
          ],
        },
      },
      result: true,
    }),
  })
  return { state: mutated.state, status: 'archived' }
}
