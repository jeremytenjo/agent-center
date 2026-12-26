import { readProjectConfig } from '../../repositories/projectConfig/projectConfig'
import type { FeatureDefinition } from '../../../schemas/feature.schema'

export type TaskRiskProfile = {
  level: 'low' | 'medium' | 'high'
  reasons: string[]
  requiresModelInversion: boolean
  requiresHumanReview: boolean
  minimumEvaluations: number
}

const HIGH_RISK_PATH =
  /(^|\/)(\(auth\)|auth|authentication|authorization|oauth|permissions?|security|secrets?|payments?|billing|migrations?|database|infra|terraform|deploy|\.github\/workflows)(\/|\.|$)/i
const SHARED_SURFACE_PATH = /(^|\/)(app|app-components|components|data|integrations)\//i

/**
 * The patterns that make a task high risk: the project's `features.highRiskPaths`
 * when set, otherwise the default list. Invalid patterns are skipped.
 */
function highRiskPatterns(paths: string[] | undefined): RegExp[] {
  if (!paths) return [HIGH_RISK_PATH]
  return paths.flatMap((source) => {
    try {
      return [new RegExp(source, 'i')]
    } catch {
      return []
    }
  })
}

export function deriveTaskRisk(props: {
  task: FeatureDefinition['tasks'][number]
  /** The project's `features.highRiskPaths`; unset uses the default list. */
  highRiskPaths?: string[]
}): {
  risk: TaskRiskProfile
} {
  const patterns = highRiskPatterns(props.highRiskPaths)
  const highRiskFiles = props.task.files.filter((file) =>
    patterns.some((pattern) => pattern.test(file.path)),
  )
  const sharedSurfaceFiles = props.task.files.filter((file) =>
    SHARED_SURFACE_PATH.test(file.path),
  )
  const reasons: string[] = []

  if (highRiskFiles.length > 0) {
    reasons.push(
      `Touches sensitive paths: ${highRiskFiles.map((file) => file.path).join(', ')}`,
    )
  }
  if (props.task.complexity === 'large') {
    reasons.push('Task is marked large.')
  }
  if (highRiskFiles.length === 0 && sharedSurfaceFiles.length > 0) {
    reasons.push('Touches shared application surfaces.')
  }

  const level = highRiskFiles.length > 0 ? 'high' : reasons.length > 0 ? 'medium' : 'low'
  return {
    risk: {
      level,
      reasons,
      requiresModelInversion: level === 'high',
      requiresHumanReview: level === 'high',
      minimumEvaluations: level === 'high' ? 2 : 1,
    },
  }
}

/** The project's `features.highRiskPaths`, or undefined for the default list. */
export async function resolveHighRiskPaths(props: {
  root: string
}): Promise<string[] | undefined> {
  const result = await readProjectConfig({ root: props.root }).catch(() => null)
  return result?.config.features?.highRiskPaths
}
