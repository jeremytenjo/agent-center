import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'

type ReferenceCheck = (params: {
  ids: string[]
  target: Set<string>
  ownerType: Finding['entityType']
  ownerId: string
  label: string
}) => void
export function validatePlanReferences(props: { feature: FeatureDefinition }): {
  findings: Finding[]
} {
  const { feature } = props
  const findings: Finding[] = []
  const add = (finding: Omit<Finding, 'featureId'>): void => {
    findings.push({ ...finding, featureId: feature.id })
  }

  // Duplicate authoring ids.
  const idOwners = new Map<string, { type: string; id: string }[]>()
  const register = (type: string, id: string): void => {
    idOwners.set(id, [...(idOwners.get(id) ?? []), { type, id }])
  }
  feature.discovery.userNeeds.forEach((item) => register('user_need', item.id))
  feature.discovery.evidence.forEach((item) => register('evidence', item.id))
  feature.discovery.assumptions.forEach((item) => register('assumption', item.id))
  feature.discovery.openQuestions.forEach((item) => register('open_question', item.id))
  feature.discovery.successMetrics.forEach((item) => register('success_metric', item.id))
  feature.discovery.businessOutcomes.forEach((item) =>
    register('business_outcome', item.id),
  )
  feature.requirements.forEach((item) => register('requirement', item.id))
  feature.acceptanceCriteria.forEach((item) => register('acceptance_criterion', item.id))
  feature.screens.forEach((item) => register('screen', item.id))
  feature.flows.forEach((item) => register('flow', item.id))
  feature.tasks.forEach((item) => register('task', item.id))
  feature.decisions.forEach((item) => register('decision', item.id))
  feature.rubrics.forEach((item) => register('rubric', item.id))
  feature.rubrics.forEach((rubric) =>
    rubric.criteria.forEach((criterion) => register('rubric_criterion', criterion.id)),
  )
  feature.evaluations.forEach((item) => register('evaluation', item.id))
  feature.productionEvaluations.forEach((item) =>
    register('production_evaluation', item.id),
  )
  for (const [id, owners] of idOwners) {
    if (owners.length > 1) {
      add({
        code: FINDING_CODES.duplicateId,
        severity: 'error',
        source: 'plan',
        entityType: owners[0].type as Finding['entityType'],
        entityId: id,
        message: `Duplicate id ${id} is used by ${owners.map((owner) => owner.type).join(', ')}.`,
        hint: 'Every authored entity must use a stable, unique id.',
      })
    }
  }

  checkFeatureReferences({ feature, add })
  return { findings }
}
function checkFeatureReferences({
  feature,
  add,
}: {
  feature: FeatureDefinition
  add: (finding: Omit<Finding, 'featureId'>) => void
}) {
  const taskIds = new Set(feature.tasks.map((task) => task.id))
  const requirementIds = new Set(
    feature.requirements.map((requirement) => requirement.id),
  )
  const criterionIds = new Set(
    feature.acceptanceCriteria.map((criterion) => criterion.id),
  )
  const screenIds = new Set(feature.screens.map((screen) => screen.id))
  const decisionIds = new Set(feature.decisions.map((decision) => decision.id))
  const rubricCriterionIds = new Set(
    feature.rubrics.flatMap((rubric) => rubric.criteria.map((criterion) => criterion.id)),
  )
  const userNeedIds = new Set(feature.discovery.userNeeds.map((need) => need.id))
  const successMetricIds = new Set(
    feature.discovery.successMetrics.map((metric) => metric.id),
  )
  const businessOutcomeIds = new Set(
    feature.discovery.businessOutcomes.map((outcome) => outcome.id),
  )

  const checkReferences = (params: {
    ids: string[]
    target: Set<string>
    ownerType: Finding['entityType']
    ownerId: string
    label: string
  }): void => {
    const missing = params.ids.filter((id) => !params.target.has(id))
    if (missing.length === 0) return
    add({
      code: FINDING_CODES.missingReference,
      severity: 'error',
      source: 'plan',
      entityType: params.ownerType,
      entityId: params.ownerId,
      message: `${params.ownerType} ${params.ownerId} references missing ${params.label}: ${missing.join(', ')}.`,
      hint: 'Fix the reference or remove it. Stable ids must resolve to an authored entity.',
    })
  }

  feature.requirements.forEach((requirement) =>
    checkReferences({
      ids: requirement.userNeedIds,
      target: userNeedIds,
      ownerType: 'requirement',
      ownerId: requirement.id,
      label: 'user needs',
    }),
  )
  feature.acceptanceCriteria.forEach((criterion) =>
    checkReferences({
      ids: criterion.requirementIds,
      target: requirementIds,
      ownerType: 'acceptance_criterion',
      ownerId: criterion.id,
      label: 'requirements',
    }),
  )
  checkTaskReferences({
    feature,
    checkReferences,
    taskIds,
    criterionIds,
    requirementIds,
    screenIds,
    decisionIds,
    rubricCriterionIds,
  })
  feature.flows.forEach((flow) => {
    checkReferences({
      ids: flow.screenIds,
      target: screenIds,
      ownerType: 'feature',
      ownerId: `flow:${flow.id}`,
      label: 'screens',
    })
    for (const step of flow.steps) {
      const invalid = [step.from, step.to].filter((screen) => !screenIds.has(screen))
      if (invalid.length > 0) {
        add({
          code: FINDING_CODES.invalidScreenTransition,
          severity: 'error',
          source: 'plan',
          entityType: 'feature',
          entityId: flow.id,
          message: `Flow ${flow.id} transition ${step.from} → ${step.to} references missing screens: ${invalid.join(', ')}.`,
          hint: 'Every transition must connect authored screens.',
        })
      } else if (
        !flow.screenIds.includes(step.from) ||
        !flow.screenIds.includes(step.to)
      ) {
        add({
          code: FINDING_CODES.invalidScreenTransition,
          severity: 'warning',
          source: 'plan',
          entityType: 'feature',
          entityId: flow.id,
          message: `Flow ${flow.id} transition ${step.from} → ${step.to} uses a screen that is not listed in the flow.`,
          hint: 'Include both endpoints in the flow screen list so each step references a defined screen.',
        })
      }
    }
  })
  checkEvidenceReferences({
    feature,
    checkReferences,
    requirementIds,
    taskIds,
    decisionIds,
    rubricCriterionIds,
    businessOutcomeIds,
    successMetricIds,
    add,
  })
}

function checkTaskReferences({
  feature,
  checkReferences,
  taskIds,
  criterionIds,
  requirementIds,
  screenIds,
  decisionIds,
  rubricCriterionIds,
}: {
  feature: FeatureDefinition
  checkReferences: ReferenceCheck
  taskIds: Set<string>
  criterionIds: Set<string>
  requirementIds: Set<string>
  screenIds: Set<string>
  decisionIds: Set<string>
  rubricCriterionIds: Set<string>
}) {
  feature.tasks.forEach((task) => {
    checkReferences({
      ids: task.dependsOn,
      target: taskIds,
      ownerType: 'task',
      ownerId: task.id,
      label: 'tasks',
    })
    checkReferences({
      ids: task.acceptanceCriteria,
      target: criterionIds,
      ownerType: 'task',
      ownerId: task.id,
      label: 'acceptance criteria',
    })
    checkReferences({
      ids: task.requirementIds,
      target: requirementIds,
      ownerType: 'task',
      ownerId: task.id,
      label: 'requirements',
    })
    checkReferences({
      ids: task.screenIds,
      target: screenIds,
      ownerType: 'task',
      ownerId: task.id,
      label: 'screens',
    })
    checkReferences({
      ids: task.decisionIds,
      target: decisionIds,
      ownerType: 'task',
      ownerId: task.id,
      label: 'decisions',
    })
    checkReferences({
      ids: task.rubricCriteria,
      target: rubricCriterionIds,
      ownerType: 'task',
      ownerId: task.id,
      label: 'rubric criteria',
    })
  })
}
function checkEvidenceReferences({
  feature,
  checkReferences,
  requirementIds,
  taskIds,
  decisionIds,
  rubricCriterionIds,
  businessOutcomeIds,
  successMetricIds,
  add,
}: {
  feature: FeatureDefinition
  checkReferences: ReferenceCheck
  requirementIds: Set<string>
  taskIds: Set<string>
  decisionIds: Set<string>
  rubricCriterionIds: Set<string>
  businessOutcomeIds: Set<string>
  successMetricIds: Set<string>
  add: (finding: Omit<Finding, 'featureId'>) => void
}) {
  feature.decisions.forEach((decision) => {
    checkReferences({
      ids: decision.affectedRequirementIds,
      target: requirementIds,
      ownerType: 'decision',
      ownerId: decision.id,
      label: 'requirements',
    })
    checkReferences({
      ids: decision.affectedTaskIds,
      target: taskIds,
      ownerType: 'decision',
      ownerId: decision.id,
      label: 'tasks',
    })
    if (decision.supersededBy) {
      checkReferences({
        ids: [decision.supersededBy],
        target: decisionIds,
        ownerType: 'decision',
        ownerId: decision.id,
        label: 'replacement decisions',
      })
    }
  })
  feature.evaluations.forEach((evaluation) => {
    checkReferences({
      ids: evaluation.requirements,
      target: requirementIds,
      ownerType: 'evaluation',
      ownerId: evaluation.id,
      label: 'requirements',
    })
    checkReferences({
      ids: evaluation.rubricCriteria,
      target: rubricCriterionIds,
      ownerType: 'evaluation',
      ownerId: evaluation.id,
      label: 'rubric criteria',
    })
    checkReferences({
      ids: evaluation.taskIds,
      target: taskIds,
      ownerType: 'evaluation',
      ownerId: evaluation.id,
      label: 'tasks',
    })
  })
  feature.productionEvaluations.forEach((evaluation) => {
    checkReferences({
      ids: evaluation.requirements,
      target: requirementIds,
      ownerType: 'evaluation',
      ownerId: evaluation.id,
      label: 'requirements',
    })
    checkReferences({
      ids: evaluation.rubricCriteria,
      target: rubricCriterionIds,
      ownerType: 'evaluation',
      ownerId: evaluation.id,
      label: 'rubric criteria',
    })
    if (
      evaluation.outcomeId &&
      !businessOutcomeIds.has(evaluation.outcomeId) &&
      !successMetricIds.has(evaluation.outcomeId)
    ) {
      add({
        code: FINDING_CODES.missingReference,
        severity: 'error',
        source: 'plan',
        entityType: 'evaluation',
        entityId: evaluation.id,
        message: `Production evaluation ${evaluation.id} references unknown outcome ${evaluation.outcomeId}.`,
      })
    }
  })
  feature.discovery.businessOutcomes.forEach((outcome) => {
    if (outcome.metricId && !successMetricIds.has(outcome.metricId)) {
      add({
        code: FINDING_CODES.missingReference,
        severity: 'error',
        source: 'discovery',
        entityType: 'discovery',
        entityId: outcome.id,
        message: `Business outcome ${outcome.id} references unknown success metric ${outcome.metricId}.`,
      })
    }
  })
}
