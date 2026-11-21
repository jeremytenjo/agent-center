import { loadFeatureBundle } from '../loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'

export async function setFeaturePinned(props: {
  root: string
  featureId: string
  pinned: boolean
}): Promise<{ pinnedAt?: string }> {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const pinnedAt = props.pinned ? new Date().toISOString() : undefined
  await mutateFeatureState({
    featureId: props.featureId,
    stateFile: bundle.stateFile,
    mutate: (state) => ({ state: { ...state, pinnedAt }, result: undefined }),
  })
  return { pinnedAt }
}
