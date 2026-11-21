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

export function deriveTaskRisk(props: { task: FeatureDefinition['tasks'][number] }): {
  risk: TaskRiskProfile
} {
  const highRiskFiles = props.task.files.filter((file) => HIGH_RISK_PATH.test(file.path))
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
