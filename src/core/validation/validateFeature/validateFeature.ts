import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { Finding } from '../../../schemas/finding.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import type { LoaderDiagnostic } from '../../loading/staticModuleLoader/staticModuleLoader'
import type {
  ArchitectureEdge,
  ArchitectureNode,
  PlannedFileComparison,
} from '../../repositories/repositoryScanner/comparePlanToRepository/comparePlanToRepository'
import { validatePlan } from '../validatePlan/validatePlan'

export type FeatureValidation = {
  findings: Finding[]
  errors: Finding[]
  warnings: Finding[]
  blocking: boolean
  planApproval: ReturnType<typeof validatePlan>['planApproval']
  rubrics: ReturnType<typeof validatePlan>['rubrics']
  decisions: ReturnType<typeof validatePlan>['decisions']
  readiness: ReturnType<typeof validatePlan>['readiness']
  progress: ReturnType<typeof validatePlan>['progress']
  criticalUnvalidatedAssumptionIds: string[]
  blockingQuestionIds: string[]
  repository?: {
    plannedFiles: PlannedFileComparison[]
    unplannedFiles: string[]
    missingPaths: string[]
    unexpectedPaths: string[]
    directories: string[]
    architecture: { nodes: ArchitectureNode[]; edges: ArchitectureEdge[] }
  }
}

export function validateFeature(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  loaderDiagnostics?: LoaderDiagnostic[]
  repositoryFindings?: Finding[]
  repository?: FeatureValidation['repository']
  claimStaleMinutes?: number
}): FeatureValidation {
  const plan = validatePlan({
    feature: props.feature,
    state: props.state,
    planVersion: props.planVersion,
    claimStaleMinutes: props.claimStaleMinutes,
  })

  const loaderFindings: Finding[] = (props.loaderDiagnostics ?? []).map((diagnostic) => ({
    code: diagnostic.code,
    severity: 'error',
    source: 'loader',
    message: diagnostic.message,
    featureId: props.feature.id,
    file: diagnostic.file,
    ...(diagnostic.line ? { line: diagnostic.line } : {}),
  }))

  const findings = [
    ...loaderFindings,
    ...plan.findings,
    ...(props.repositoryFindings ?? []),
  ]
  const errors = findings.filter((finding) => finding.severity === 'error')
  const warnings = findings.filter((finding) => finding.severity === 'warning')

  return {
    findings,
    errors,
    warnings,
    blocking: errors.length > 0,
    planApproval: plan.planApproval,
    rubrics: plan.rubrics,
    decisions: plan.decisions,
    readiness: plan.readiness,
    progress: plan.progress,
    criticalUnvalidatedAssumptionIds: plan.criticalUnvalidatedAssumptionIds,
    blockingQuestionIds: plan.blockingQuestionIds,
    repository: props.repository,
  }
}
