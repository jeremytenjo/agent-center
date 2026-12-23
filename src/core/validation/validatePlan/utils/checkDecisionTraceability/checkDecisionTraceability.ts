import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'
import type { resolveDecisions } from '../../../../decisions/resolveDecisions/resolveDecisions'
export function checkDecisionTraceability({
  feature,
  add,
  requiresApproval,
  decisions,
}: {
  feature: FeatureDefinition
  add: (finding: Omit<Finding, 'featureId'>) => void
  requiresApproval: boolean
  decisions: ReturnType<typeof resolveDecisions>
}) {
  // Decision traceability.
  for (const decision of decisions.decisions) {
    if (decision.authoredStatus === 'approved' && !decision.approval) {
      add({
        code: FINDING_CODES.unapprovedDecision,
        severity: 'warning',
        source: 'approval',
        entityType: 'decision',
        entityId: decision.decision.id,
        message: `Decision ${decision.decision.id} is authored as approved but has no human approval record.`,
        hint: 'Record a human decision approval, or leave the decision proposed.',
      })
    }
    if (decision.decision.status === 'superseded' && !decision.decision.supersededBy) {
      add({
        code: FINDING_CODES.supersededDecisionWithoutReplacement,
        severity: 'error',
        source: 'plan',
        entityType: 'decision',
        entityId: decision.decision.id,
        message: `Decision ${decision.decision.id} is superseded but does not name its replacement.`,
      })
    }
    if (decision.effectiveStatus === 'proposed') {
      const affectsMustRequirement = decision.decision.affectedRequirementIds.some(
        (id) =>
          feature.requirements.find((requirement) => requirement.id === id)?.priority ===
          'must',
      )
      if (requiresApproval) {
        add({
          code: FINDING_CODES.unapprovedDecision,
          severity: 'error',
          source: 'approval',
          entityType: 'decision',
          entityId: decision.decision.id,
          message: `Decision ${decision.decision.id} is still proposed. Every decision must be approved before the feature leaves draft.`,
          hint: 'Approve the decision, or set the feature back to draft.',
        })
      } else if (affectsMustRequirement) {
        add({
          code: FINDING_CODES.unapprovedDecision,
          severity: 'warning',
          source: 'approval',
          entityType: 'decision',
          entityId: decision.decision.id,
          message: `Proposed decision ${decision.decision.id} affects a must requirement and is not approved.`,
        })
      }
    }
  }
  for (const task of feature.tasks) {
    for (const decisionId of task.decisionIds) {
      const resolved = decisions.decisions.find(
        (decision) => decision.decision.id === decisionId,
      )
      if (resolved?.effectiveStatus === 'superseded') {
        add({
          code: FINDING_CODES.decisionContradiction,
          severity: 'error',
          source: 'plan',
          entityType: 'task',
          entityId: task.id,
          message: `Task ${task.id} implements superseded decision ${decisionId}.`,
          hint: 'Update the task to reference the replacement decision.',
        })
      } else if (resolved && resolved.effectiveStatus === 'proposed') {
        add({
          code: FINDING_CODES.unapprovedDecision,
          severity: requiresApproval ? 'error' : 'warning',
          source: 'plan',
          entityType: 'task',
          entityId: task.id,
          message: `Task ${task.id} depends on proposed decision ${decisionId}.`,
        })
      }
    }
  }
}
