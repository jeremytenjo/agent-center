import {
  DEFAULT_AUTONOMY,
  type AutonomyChoice,
  type AutonomyKind,
} from '../../../schemas/autonomy.schema'
import type {
  ProjectConfig,
  ProjectConfigPatch,
} from '../../../schemas/projectConfig.schema'

const quote = (value: string): string => JSON.stringify(value)

/** Apply the `features` part of a settings patch: its folder and agent autonomy. */
export function applyFeaturesPatch(props: {
  base: ProjectConfig['features']
  patch: NonNullable<ProjectConfigPatch['features']>
}): ProjectConfig['features'] {
  const features = { ...props.base }
  if ('path' in props.patch) {
    const value = props.patch.path?.trim()
    if (value) features.path = value
    else delete features.path
  }
  if (props.patch.autonomy) {
    const autonomy = { ...features.autonomy }
    for (const [kind, choice] of Object.entries(props.patch.autonomy) as [
      AutonomyKind,
      AutonomyChoice | null,
    ][]) {
      if (choice) autonomy[kind] = choice
      else delete autonomy[kind]
    }
    if (Object.keys(autonomy).length > 0) features.autonomy = autonomy
    else delete features.autonomy
  }
  return Object.keys(features).length > 0 ? features : undefined
}

/** The `features` block of a regenerated config file. */
export function serializeFeatures(features: ProjectConfig['features']): string[] {
  if (!features) return []
  const lines: string[] = []
  if (features.path) lines.push(`    path: ${quote(features.path)},`)
  const autonomy = Object.entries(features.autonomy ?? {})
  if (autonomy.length > 0) {
    lines.push('    autonomy: {')
    for (const [kind, choice] of autonomy) lines.push(`      ${kind}: ${quote(choice)},`)
    lines.push('    },')
  }
  if (features.highRiskPaths)
    lines.push(`    highRiskPaths: ${JSON.stringify(features.highRiskPaths)},`)
  return lines.length > 0 ? ['  features: {', ...lines, '  },'] : []
}

/** Who decides each kind: the project's choices over the defaults. */
export function effectiveAutonomy(
  features: ProjectConfig['features'],
): Record<AutonomyKind, AutonomyChoice> {
  return { ...DEFAULT_AUTONOMY, ...features?.autonomy }
}
