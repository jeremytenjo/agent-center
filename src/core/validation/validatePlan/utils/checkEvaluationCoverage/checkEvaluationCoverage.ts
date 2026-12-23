import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'
import type { resolveRubrics } from '../../../../rubrics/resolveRubrics/resolveRubrics'
export function checkEvaluationCoverage({
  feature,
  add,
  rubrics,
}: {
  feature: FeatureDefinition
  add: (finding: Omit<Finding, 'featureId'>) => void
  rubrics: ReturnType<typeof resolveRubrics>
}) {
  // Evaluation coverage.
  const evaluatedCriteria = new Set([
    ...feature.evaluations.flatMap((evaluation) => evaluation.rubricCriteria),
    ...feature.productionEvaluations.flatMap((evaluation) => evaluation.rubricCriteria),
  ])
  for (const criterion of rubrics.criticalCriteria) {
    if (!evaluatedCriteria.has(criterion.id)) {
      add({
        code: FINDING_CODES.missingCriticalEvaluationCoverage,
        severity: 'error',
        source: 'plan',
        entityType: 'rubric',
        entityId: criterion.id,
        message: `Critical rubric criterion ${criterion.id} has no evaluation definition.`,
        hint: 'Critical criteria must have a pre-release or production evaluation.',
      })
    }
  }
  for (const evaluation of feature.evaluations) {
    if (evaluation.rubricCriteria.length === 0) {
      add({
        code: FINDING_CODES.evaluationWithoutRubricCriteria,
        severity: 'warning',
        source: 'plan',
        entityType: 'evaluation',
        entityId: evaluation.id,
        message: `Evaluation ${evaluation.id} does not reference any rubric criteria.`,
      })
    }
    if (evaluation.requirements.length === 0) {
      add({
        code: FINDING_CODES.evaluationWithoutRubricCriteria,
        severity: 'warning',
        source: 'plan',
        entityType: 'evaluation',
        entityId: evaluation.id,
        message: `Evaluation ${evaluation.id} does not trace to a requirement.`,
      })
    }
  }
  for (const requirement of feature.requirements.filter(
    (candidate) => candidate.priority === 'must',
  )) {
    const covered = [...feature.evaluations, ...feature.productionEvaluations].some(
      (evaluation) => evaluation.requirements.includes(requirement.id),
    )
    if (!covered) {
      add({
        code: FINDING_CODES.missingEvaluationDefinition,
        severity: 'warning',
        source: 'plan',
        entityType: 'requirement',
        entityId: requirement.id,
        message: `Must requirement ${requirement.id} has no evaluation definition.`,
        hint: 'Add a pre-release or production evaluation that verifies it.',
      })
    }
  }
  for (const evaluation of feature.productionEvaluations) {
    if (!evaluation.target.trim() || !evaluation.measurementMethod.trim()) {
      add({
        code: FINDING_CODES.productionEvaluationMissingTarget,
        severity: 'error',
        source: 'plan',
        entityType: 'evaluation',
        entityId: evaluation.id,
        message: `Production evaluation ${evaluation.id} needs a target and a measurement method.`,
      })
    }
  }
}
