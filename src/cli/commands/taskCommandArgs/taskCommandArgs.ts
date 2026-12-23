import { type ParsedArgs, getStringFlag } from '../../parseArgs/parseArgs'
import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { discoverFeatures } from '../../../core/features/discoverFeatures/discoverFeatures'

export function requireString(props: {
  args: ParsedArgs
  name: string
  hint: string
}): string {
  const value = getStringFlag({ args: props.args, name: props.name })
  if (!value?.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Missing --${props.name}. ${props.hint}`,
    })
  }
  return value
}

export function optionalRevision(args: ParsedArgs): number | undefined {
  const raw = getStringFlag({ args, name: 'expected-revision' })
  if (!raw) return undefined
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `--expected-revision must be a non-negative integer, received ${raw}.`,
    })
  }
  return value
}

export async function loadBundleForFeature(props: {
  root: string
  featureId: string
}): Promise<Awaited<ReturnType<typeof loadFeatureBundle>>> {
  return loadFeatureBundle({ root: props.root, featureId: props.featureId })
}

export async function resolveTaskBundle(props: {
  root: string
  args: ParsedArgs
  taskId: string
}): Promise<{
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  featureId: string
}> {
  const requestedFeature = getStringFlag({ args: props.args, name: 'feature' })
  if (requestedFeature) {
    const bundle = await loadBundleForFeature({
      root: props.root,
      featureId: requestedFeature,
    })
    if (!bundle.feature.tasks.some((task) => task.id === props.taskId)) {
      throw new AgentCenterError({
        code: ERROR_CODES.taskNotFound,
        message: `Task ${props.taskId} does not exist in feature ${requestedFeature}.`,
      })
    }
    return { bundle, featureId: requestedFeature }
  }

  const discovery = await discoverFeatures({ root: props.root })
  const matches = discovery.features.filter((feature) =>
    feature.tasks.some((task) => task.id === props.taskId),
  )
  if (matches.length === 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.taskNotFound,
      message: `Task ${props.taskId} was not found in any feature. Pass --feature <feature-id> if the repository has multiple features.`,
    })
  }
  if (matches.length > 1) {
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: `Task ${props.taskId} exists in multiple features: ${matches.map((feature) => feature.id).join(', ')}. Pass --feature.`,
    })
  }
  return {
    bundle: await loadBundleForFeature({ root: props.root, featureId: matches[0].id }),
    featureId: matches[0].id,
  }
}
