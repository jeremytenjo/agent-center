import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'
export function checkRequirementCoverage({
  feature,
  add,
}: {
  feature: FeatureDefinition
  add: (finding: Omit<Finding, 'featureId'>) => void
}) {
  // Requirement and acceptance criterion coverage.
  if (feature.acceptanceCriteria.length === 0) {
    add({
      code: FINDING_CODES.missingAcceptanceCriteria,
      severity: 'error',
      source: 'plan',
      entityType: 'feature',
      entityId: feature.id,
      message: 'The feature has no acceptance criteria.',
      hint: 'Define observable, traceable criteria before approval.',
    })
  }
  if (feature.tasks.length === 0 && feature.status !== 'draft') {
    add({
      code: FINDING_CODES.missingTasks,
      severity: 'error',
      source: 'plan',
      entityType: 'feature',
      entityId: feature.id,
      message: 'The approved feature has no implementation tasks.',
    })
  }
  for (const requirement of feature.requirements) {
    const criterionIdsForRequirement = feature.acceptanceCriteria
      .filter((criterion) => criterion.requirementIds.includes(requirement.id))
      .map((criterion) => criterion.id)
    if (criterionIdsForRequirement.length === 0) {
      add({
        code: FINDING_CODES.missingRequirementCoverage,
        severity: requirement.priority === 'must' ? 'error' : 'warning',
        source: 'plan',
        entityType: 'requirement',
        entityId: requirement.id,
        message: `Requirement ${requirement.id} is not covered by an acceptance criterion.`,
        hint: 'Add or link an acceptance criterion that proves the requirement.',
      })
      continue
    }
    const taskCoverage = feature.tasks.filter((task) =>
      task.acceptanceCriteria.some((criterionId) =>
        criterionIdsForRequirement.includes(criterionId),
      ),
    )
    if (taskCoverage.length === 0) {
      add({
        code: FINDING_CODES.missingAcceptanceCriterionCoverage,
        severity: 'warning',
        source: 'plan',
        entityType: 'requirement',
        entityId: requirement.id,
        message: `Requirement ${requirement.id} has acceptance criteria but no task claims their implementation.`,
      })
    }
  }
  for (const criterion of feature.acceptanceCriteria) {
    const taskCoverage = feature.tasks.filter((task) =>
      task.acceptanceCriteria.includes(criterion.id),
    )
    if (taskCoverage.length === 0) {
      add({
        code: FINDING_CODES.missingAcceptanceCriterionCoverage,
        severity: 'warning',
        source: 'plan',
        entityType: 'acceptance_criterion',
        entityId: criterion.id,
        message: `Acceptance criterion ${criterion.id} is not assigned to any task.`,
      })
    }
  }
}
