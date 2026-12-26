import { checkPlanDependencies } from './utils/checkPlanDependencies/checkPlanDependencies'
import { checkRequirementCoverage } from './utils/checkRequirementCoverage/checkRequirementCoverage'
import { checkEvaluationCoverage } from './utils/checkEvaluationCoverage/checkEvaluationCoverage'
import { checkApprovals } from './utils/checkApprovals/checkApprovals'
import { checkDecisionTraceability } from './utils/checkDecisionTraceability/checkDecisionTraceability'
import { checkFigmaReferences } from './utils/checkFigmaReferences/checkFigmaReferences'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { Finding } from '../../../schemas/finding.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'
import { resolveDecisions } from '../../decisions/resolveDecisions/resolveDecisions'
import { resolveRubrics } from '../../rubrics/resolveRubrics/resolveRubrics'
import { calculateTaskProgress } from '../../tasks/calculateTaskProgress/calculateTaskProgress'
import { deriveTaskReadiness } from '../../tasks/deriveTaskReadiness/deriveTaskReadiness'
import { validateDiscovery } from '../validateDiscovery/validateDiscovery'
import { validatePlanReferences } from './utils/validatePlanReferences/validatePlanReferences'
import { validateExecutionState } from './utils/validateExecutionState/validateExecutionState'

export function validatePlan(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  claimStaleMinutes?: number
}): {
  findings: Finding[]
  planApproval: ReturnType<typeof resolvePlanApproval>
  rubrics: ReturnType<typeof resolveRubrics>
  decisions: ReturnType<typeof resolveDecisions>
  readiness: ReturnType<typeof deriveTaskReadiness>
  progress: ReturnType<typeof calculateTaskProgress>
  criticalUnvalidatedAssumptionIds: string[]
  blockingQuestionIds: string[]
} {
  const findings: Finding[] = []
  const feature = props.feature
  const featureId = feature.id
  const add = (finding: Omit<Finding, 'featureId'>): void => {
    findings.push({ ...finding, featureId })
  }

  const discovery = validateDiscovery({ feature })
  findings.push(...discovery.findings)

  const planApproval = resolvePlanApproval({
    feature: feature,
    planVersion: props.planVersion,
    approvals: props.state.plan.approvals,
    sectionApprovals: props.state.sectionApprovals,
  })
  const rubrics = resolveRubrics({ feature, state: props.state })
  const decisions = resolveDecisions({ feature, state: props.state })
  const readiness = deriveTaskReadiness({
    feature,
    state: props.state,
    planVersion: props.planVersion,
    planApproved: planApproval.approved,
    claimStaleMinutes: props.claimStaleMinutes,
  })
  const progress = calculateTaskProgress({
    readiness: readiness.tasks,
    planApproved: planApproval.approved,
  })

  findings.push(...validatePlanReferences({ feature }).findings)

  const requiresApproval = feature.status !== 'draft'
  checkPlanDependencies({ feature, add })
  checkRequirementCoverage({ feature, add })
  checkEvaluationCoverage({ feature, add, rubrics })
  checkApprovals({
    feature,
    add,
    requiresApproval,
    planApproval,
    rubrics,
    discovery,
    findings,
  })
  checkDecisionTraceability({ feature, add, requiresApproval, decisions })
  checkFigmaReferences({ feature, add })
  findings.push(
    ...validateExecutionState({
      feature,
      state: props.state,
      planVersion: props.planVersion,
    }).findings,
  )

  return {
    findings,
    planApproval,
    rubrics,
    decisions,
    readiness,
    progress,
    criticalUnvalidatedAssumptionIds: discovery.criticalUnvalidatedAssumptionIds,
    blockingQuestionIds: discovery.blockingQuestionIds,
  }
}
