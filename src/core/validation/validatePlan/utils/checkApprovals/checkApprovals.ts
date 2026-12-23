import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'
import type { resolvePlanApproval } from '../../../../approvals/resolvePlanApproval/resolvePlanApproval'
import type { resolveRubrics } from '../../../../rubrics/resolveRubrics/resolveRubrics'
import type { validateDiscovery } from '../../../validateDiscovery/validateDiscovery'
export function checkApprovals({
  feature,
  add,
  requiresApproval,
  planApproval,
  rubrics,
  discovery,
  findings,
}: {
  feature: FeatureDefinition
  add: (finding: Omit<Finding, 'featureId'>) => void
  requiresApproval: boolean
  planApproval: ReturnType<typeof resolvePlanApproval>
  rubrics: ReturnType<typeof resolveRubrics>
  discovery: ReturnType<typeof validateDiscovery>
  findings: Finding[]
}) {
  // Approval gate.
  if (!planApproval.approved) {
    add({
      code: planApproval.stale
        ? FINDING_CODES.planApprovalStale
        : FINDING_CODES.missingApprovedSuccessCriteria,
      severity: requiresApproval ? 'error' : 'warning',
      source: 'approval',
      entityType: 'feature',
      entityId: feature.id,
      message: planApproval.stale
        ? 'The feature definitions changed after the last human approval. The current plan version is not approved.'
        : 'The current plan version has not been approved by a human.',
      hint: 'Review the problem, outcomes, criteria, rubrics, evaluations, and decisions, then record a human approval.',
    })
  } else if (planApproval.currentApproval) {
    const checklist = planApproval.currentApproval.checklist
    if (
      !checklist.problemUnderstood ||
      !checklist.usersIdentified ||
      !checklist.outcomeClear ||
      !checklist.worthBuilding
    ) {
      add({
        code: FINDING_CODES.missingApprovedSuccessCriteria,
        severity: 'error',
        source: 'approval',
        entityType: 'feature',
        entityId: feature.id,
        message:
          'The current approval is incomplete: every human confirmation step must be checked.',
      })
    }
    const unacknowledged = discovery.criticalUnvalidatedAssumptionIds.filter(
      (id) => !planApproval.currentApproval?.acknowledgedAssumptionIds.includes(id),
    )
    if (unacknowledged.length > 0) {
      add({
        code: FINDING_CODES.criticalUnvalidatedAssumption,
        severity: 'warning',
        source: 'approval',
        entityType: 'feature',
        entityId: feature.id,
        message: `The approval did not acknowledge critical unvalidated assumptions: ${unacknowledged.join(', ')}.`,
        hint: 'Re-approve with explicit acknowledgement so the risk is visible.',
      })
    }
  }

  if (planApproval.currentApproval) {
    const acknowledged = new Set(planApproval.currentApproval.acknowledgedAssumptionIds)
    for (let index = findings.length - 1; index >= 0; index -= 1) {
      const finding = findings[index]
      if (
        finding.code === FINDING_CODES.criticalUnvalidatedAssumption &&
        finding.source === 'discovery' &&
        finding.entityId &&
        acknowledged.has(finding.entityId)
      ) {
        findings.splice(index, 1)
      }
    }
  }

  if (rubrics.rubrics.length === 0) {
    add({
      code: FINDING_CODES.rubricApprovalMissing,
      severity: requiresApproval ? 'error' : 'warning',
      source: 'approval',
      entityType: 'rubric',
      entityId: feature.id,
      message: 'The feature has no quality rubric.',
      hint: 'Define what success looks like, including critical criteria.',
    })
  }
  for (const rubric of rubrics.rubrics) {
    if (rubric.rubric.criteria.length === 0) {
      add({
        code: FINDING_CODES.emptyRubric,
        severity: 'warning',
        source: 'plan',
        entityType: 'rubric',
        entityId: rubric.rubric.id,
        message: `Rubric ${rubric.rubric.id} has no criteria.`,
      })
    } else if (rubric.criticalCriteria.length === 0) {
      add({
        code: FINDING_CODES.emptyRubric,
        severity: 'warning',
        source: 'approval',
        entityType: 'rubric',
        entityId: rubric.rubric.id,
        message: `Rubric ${rubric.rubric.id} does not identify any critical criteria.`,
        hint: 'Mark the requirements that must not fail, or state why none are critical.',
      })
    }
    if (rubric.stale) {
      add({
        code: FINDING_CODES.rubricApprovalStale,
        severity: 'error',
        source: 'approval',
        entityType: 'rubric',
        entityId: rubric.rubric.id,
        message: `Rubric ${rubric.rubric.id} changed after approval without a new approved version.`,
        hint: 'Bump the rubric version and obtain a new human approval, or revert the change.',
      })
    } else if (!rubric.approved) {
      add({
        code: FINDING_CODES.rubricApprovalMissing,
        severity: requiresApproval ? 'error' : 'warning',
        source: 'approval',
        entityType: 'rubric',
        entityId: rubric.rubric.id,
        message: `Rubric ${rubric.rubric.id} v${rubric.rubric.version} has not been approved by a human.`,
      })
    }
  }
}
