import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { Finding } from '../../../schemas/finding.schema'
import { FINDING_CODES } from '../../../schemas/finding.schema'

export function validateDiscovery(props: { feature: FeatureDefinition }): {
  findings: Finding[]
  criticalUnvalidatedAssumptionIds: string[]
  blockingQuestionIds: string[]
} {
  const findings: Finding[] = []
  const discovery = props.feature.discovery

  if (!discovery.problem.trim()) {
    findings.push({
      code: FINDING_CODES.missingProblemStatement,
      severity: 'error',
      source: 'discovery',
      featureId: props.feature.id,
      entityType: 'discovery',
      entityId: 'problem',
      message: 'The feature has no problem statement.',
      hint: 'Record the user problem this feature exists to solve. Do not invent evidence.',
    })
  }

  if (discovery.targetUsers.filter((user) => user.trim()).length === 0) {
    findings.push({
      code: FINDING_CODES.missingTargetUsers,
      severity: 'error',
      source: 'discovery',
      featureId: props.feature.id,
      entityType: 'discovery',
      entityId: 'targetUsers',
      message: 'The feature has no target users.',
      hint: 'Name the user roles affected by the problem.',
    })
  }

  if (!discovery.desiredOutcome.trim()) {
    findings.push({
      code: FINDING_CODES.missingDesiredOutcome,
      severity: 'error',
      source: 'discovery',
      featureId: props.feature.id,
      entityType: 'discovery',
      entityId: 'desiredOutcome',
      message: 'The feature has no desired user outcome.',
      hint: 'Describe how the user’s situation should change.',
    })
  }

  if (discovery.successMetrics.length === 0) {
    findings.push({
      code: FINDING_CODES.missingSuccessMetric,
      severity: 'warning',
      source: 'discovery',
      featureId: props.feature.id,
      entityType: 'discovery',
      entityId: 'successMetrics',
      message: 'No success metrics are defined for a measurable desired outcome.',
      hint: 'Add a product or business metric, or state explicitly why the outcome is not yet measurable.',
    })
  }

  const criticalUnvalidatedAssumptionIds = discovery.assumptions
    .filter(
      (assumption) =>
        assumption.status === 'unvalidated' && assumption.impact === 'critical',
    )
    .map((assumption) => assumption.id)

  for (const assumption of discovery.assumptions.filter(
    (candidate) => candidate.status === 'unvalidated' && candidate.impact === 'critical',
  )) {
    findings.push({
      code: FINDING_CODES.criticalUnvalidatedAssumption,
      severity: 'warning',
      source: 'discovery',
      featureId: props.feature.id,
      entityType: 'discovery',
      entityId: assumption.id,
      message: `Critical assumption ${assumption.id} is unvalidated.`,
      hint: 'A human must acknowledge this assumption before approving the plan. Do not present it as evidence.',
    })
  }

  if (props.feature.status === 'draft') {
    for (const question of discovery.openQuestions.filter(
      (candidate) => candidate.status === 'open',
    )) {
      findings.push({
        code: FINDING_CODES.draftOpenQuestion,
        severity: 'error',
        source: 'discovery',
        featureId: props.feature.id,
        entityType: 'discovery',
        entityId: question.id,
        message: `Draft feature has unresolved open question ${question.id}: ${question.question}`,
        hint: 'Resolve the question with the feature planner before creating the draft, or answer/remove it now.',
      })
    }
  }

  for (const question of discovery.openQuestions.filter(
    (candidate) => candidate.blocking && candidate.status === 'open',
  )) {
    findings.push({
      code: FINDING_CODES.blockingOpenQuestion,
      severity: 'error',
      source: 'discovery',
      featureId: props.feature.id,
      entityType: 'discovery',
      entityId: question.id,
      message: `Blocking open question ${question.id} is unresolved: ${question.question}`,
      hint: 'Resolve the question or mark it non-blocking with an explicit fallback before approval.',
    })
  }

  const userNeedIds = new Set(discovery.userNeeds.map((need) => need.id))
  for (const requirement of props.feature.requirements) {
    const missingNeeds = requirement.userNeedIds.filter((id) => !userNeedIds.has(id))
    if (requirement.userNeedIds.length === 0) {
      findings.push({
        code: FINDING_CODES.requirementWithoutUserNeed,
        severity: requirement.priority === 'must' ? 'warning' : 'info',
        source: 'discovery',
        featureId: props.feature.id,
        entityType: 'requirement',
        entityId: requirement.id,
        message: `Requirement ${requirement.id} is not traced to a user need.`,
        hint: 'Link it to a user need, or explain why it is a constraint rather than a user requirement.',
      })
    } else if (missingNeeds.length > 0) {
      findings.push({
        code: FINDING_CODES.missingReference,
        severity: 'error',
        source: 'discovery',
        featureId: props.feature.id,
        entityType: 'requirement',
        entityId: requirement.id,
        message: `Requirement ${requirement.id} references unknown user needs: ${missingNeeds.join(', ')}.`,
      })
    }
  }

  return {
    findings,
    criticalUnvalidatedAssumptionIds,
    blockingQuestionIds: discovery.openQuestions
      .filter((question) => question.blocking && question.status === 'open')
      .map((question) => question.id),
  }
}
