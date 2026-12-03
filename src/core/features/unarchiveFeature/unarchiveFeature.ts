import type { FeatureState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { isFeatureArchived } from '../deriveFeatureStage/deriveFeatureStage'
import { loadFeatureBundle } from '../loadFeatureBundle/loadFeatureBundle'

/** Restores a deliberate human decision to resume work on a shipped feature. */
export async function unarchiveFeature(props: {
  root: string
  featureId: string
  by: string
  reason: string
  now?: string
}): Promise<{ state: FeatureState; status: 'unarchived' }> {
  const by = props.by.trim()
  const reason = props.reason.trim()
  if (!by)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'An unarchive actor is required.',
    })
  if (!reason)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'An unarchive reason is required.',
    })
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  if (!isFeatureArchived(bundle.state)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidTransition,
      message: `Feature ${props.featureId} is not archived.`,
    })
  }
  const at = props.now ?? new Date().toISOString()
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.featureId,
    stateFile: bundle.stateFile,
    mutate: (state) => ({
      state: {
        ...state,
        archive: {
          events: [
            ...(state.archive?.events ?? []),
            { at, actor: by, action: 'unarchived' as const, reason },
          ],
        },
      },
      result: true,
    }),
  })
  return { state: mutated.state, status: 'unarchived' }
}
