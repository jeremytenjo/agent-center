import { FeatureManagerError, ERROR_CODES } from '../../core/errors/FeatureManagerError'
import { discoverFeatures } from '../../core/features/discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'

export async function resolveTaskBundleForTool(props: {
  root: string
  taskId: string
  featureId?: string
}): Promise<{
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  featureId: string
}> {
  if (props.featureId) {
    const bundle = await loadFeatureBundle({
      root: props.root,
      featureId: props.featureId,
    })
    if (!bundle.feature.tasks.some((task) => task.id === props.taskId)) {
      throw new FeatureManagerError({
        code: ERROR_CODES.taskNotFound,
        message: `Task ${props.taskId} does not exist in feature ${props.featureId}.`,
      })
    }
    return { bundle, featureId: props.featureId }
  }

  const discovery = await discoverFeatures({ root: props.root })
  const matches = discovery.features.filter((feature) =>
    feature.tasks.some((task) => task.id === props.taskId),
  )
  if (matches.length === 0) {
    throw new FeatureManagerError({
      code: ERROR_CODES.taskNotFound,
      message: `Task ${props.taskId} was not found in any feature.`,
    })
  }
  if (matches.length > 1) {
    throw new FeatureManagerError({
      code: ERROR_CODES.conflict,
      message: `Task ${props.taskId} exists in multiple features: ${matches.map((feature) => feature.id).join(', ')}. Pass featureId.`,
    })
  }
  return {
    bundle: await loadFeatureBundle({ root: props.root, featureId: matches[0].id }),
    featureId: matches[0].id,
  }
}
