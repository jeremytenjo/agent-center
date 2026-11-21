import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { Finding } from '../../../schemas/finding.schema'
import { FINDING_CODES } from '../../../schemas/finding.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'
import { resolveDecisions } from '../../decisions/resolveDecisions/resolveDecisions'
import { detectCycles } from '../../dependencies/detectCycles/detectCycles'
import { resolveRubrics } from '../../rubrics/resolveRubrics/resolveRubrics'
import { calculateTaskProgress } from '../../tasks/calculateTaskProgress/calculateTaskProgress'
import { deriveTaskReadiness } from '../../tasks/deriveTaskReadiness/deriveTaskReadiness'
import { validateDiscovery } from '../validateDiscovery/validateDiscovery'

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
  const evaluationIds = new Set(feature.evaluations.map((evaluation) => evaluation.id))
  const productionEvaluationIds = new Set(
    feature.productionEvaluations.map((evaluation) => evaluation.id),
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

  // Task dependency cycles.
  const taskCycles = detectCycles({
    nodes: feature.tasks.map((task) => task.id),
    edges: feature.tasks.flatMap((task) =>
      task.dependsOn.map((dependency) => ({ from: task.id, to: dependency })),
    ),
  })
  for (const cycle of taskCycles.cycles) {
    add({
      code: FINDING_CODES.circularTaskDependency,
      severity: 'error',
      source: 'plan',
      entityType: 'task',
      entityId: cycle[0],
      message: `Circular task dependency: ${[...cycle, cycle[0]].join(' → ')}.`,
      hint: 'Remove the cycle before approving or claiming work.',
    })
  }

  // Planned file dependency cycles and ownership.
  const plannedPaths = new Set(
    feature.tasks.flatMap((task) => task.files.map((file) => file.path)),
  )
  const fileEdges = feature.tasks.flatMap((task) =>
    task.files.flatMap((file) =>
      file.imports
        .filter((imported) => plannedPaths.has(imported))
        .map((imported) => ({ from: file.path, to: imported })),
    ),
  )
  const fileCycles = detectCycles({ nodes: [...plannedPaths], edges: fileEdges })
  for (const cycle of fileCycles.cycles) {
    add({
      code: FINDING_CODES.circularFileDependency,
      severity: 'error',
      source: 'plan',
      entityType: 'file',
      entityId: cycle[0],
      message: `Circular planned file dependency: ${[...cycle, cycle[0]].join(' → ')}.`,
      hint: 'Break the cycle or move shared code into a lower-level module.',
    })
  }

  const ownersByPath = new Map<string, { taskId: string; operation: string }[]>()
  for (const task of feature.tasks) {
    const seenPaths = new Set<string>()
    for (const file of task.files) {
      if (!file.path.trim() || file.path.startsWith('/') || file.path.includes('..')) {
        add({
          code: FINDING_CODES.repositoryBoundaryViolation,
          severity: 'error',
          source: 'plan',
          entityType: 'file',
          entityId: file.path,
          message: `Planned file path must be repository-relative and may not contain "..": ${file.path}`,
        })
      }
      if (seenPaths.has(file.path)) {
        add({
          code: FINDING_CODES.duplicateTaskFile,
          severity: 'warning',
          source: 'plan',
          entityType: 'task',
          entityId: task.id,
          message: `Task ${task.id} lists ${file.path} more than once.`,
        })
      }
      seenPaths.add(file.path)
      ownersByPath.set(file.path, [
        ...(ownersByPath.get(file.path) ?? []),
        { taskId: task.id, operation: file.operation },
      ])
    }
    if (task.files.length === 0) {
      add({
        code: FINDING_CODES.taskMissingFiles,
        severity: 'warning',
        source: 'plan',
        entityType: 'task',
        entityId: task.id,
        message: `Task ${task.id} has no planned files.`,
        hint: 'List the files the implementation agent may create, modify, or reuse.',
      })
    }
  }
  for (const [path, owners] of ownersByPath) {
    const ownersWithWrite = owners.filter((owner) => owner.operation !== 'reuse')
    const uniqueTaskIds = new Set(ownersWithWrite.map((owner) => owner.taskId))
    if (uniqueTaskIds.size > 1) {
      add({
        code: FINDING_CODES.conflictingFileOwnership,
        severity: 'error',
        source: 'plan',
        entityType: 'file',
        entityId: path,
        message: `File ${path} is written by multiple tasks: ${[...uniqueTaskIds].join(', ')}.`,
        hint: 'Assign one owning task and let other tasks reuse the file.',
      })
    }
  }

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

  // Approval gate.
  const requiresApproval = feature.status !== 'draft'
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

  // Figma references.
  const figmaRefs: { id: string; type: Finding['entityType']; figma: unknown }[] = [
    { id: feature.id, type: 'feature', figma: feature.figma },
    ...feature.screens.map((screen) => ({
      id: screen.id,
      type: 'screen' as const,
      figma: screen.figma,
    })),
    ...feature.tasks.map((task) => ({
      id: task.id,
      type: 'task' as const,
      figma: task.figma,
    })),
    ...feature.flows.map((flow) => ({
      id: flow.id,
      type: 'feature' as const,
      figma: flow.figma,
    })),
  ]
  for (const ref of figmaRefs) {
    if (!ref.figma) continue
    const value = ref.figma as { fileKey?: string; nodeId?: string; url?: string }
    if (!value.fileKey && !value.nodeId && !value.url) {
      add({
        code: FINDING_CODES.figmaReferenceIncomplete,
        severity: 'warning',
        source: 'plan',
        entityType: ref.type,
        entityId: ref.id,
        message: `${ref.type} ${ref.id} has an empty Figma reference.`,
        hint: 'Record a file key, node id, or URL, or remove the reference.',
      })
    }
  }

  // Execution state consistency.
  const taskById = new Map(feature.tasks.map((task) => [task.id, task]))
  for (const [taskId, state] of Object.entries(props.state.tasks)) {
    const task = taskById.get(taskId)
    if (!task) {
      add({
        code: FINDING_CODES.invalidTaskState,
        severity: 'error',
        source: 'state',
        entityType: 'task',
        entityId: taskId,
        message: `Execution state references unknown task ${taskId}.`,
        hint: 'Remove stale state or restore the task definition.',
      })
      continue
    }
    if (
      ['in_progress', 'implemented', 'in_review', 'verified'].includes(state.status) &&
      (!state.claimedBy || !state.claimSession)
    ) {
      add({
        code: FINDING_CODES.invalidTaskState,
        severity: 'warning',
        source: 'state',
        entityType: 'task',
        entityId: taskId,
        message: `Task ${taskId} is ${state.status} but has no recorded claim.`,
      })
    }
    if (
      state.planVersion &&
      state.planVersion !== props.planVersion &&
      state.status !== 'changes_required' &&
      state.status !== 'todo'
    ) {
      add({
        code: FINDING_CODES.stalePlanVersion,
        severity: 'error',
        source: 'state',
        entityType: 'task',
        entityId: taskId,
        message: `Task ${taskId} was claimed under stale plan ${state.planVersion}.`,
        hint: 'Review the new plan and re-claim the task before continuing.',
      })
    }
    if (
      ['in_progress', 'implemented', 'in_review', 'verified'].includes(state.status) &&
      task.dependsOn.some((dependencyId) => {
        const dependencyState = props.state.tasks[dependencyId]
        return dependencyState?.status !== 'verified'
      })
    ) {
      add({
        code: FINDING_CODES.unverifiedDependency,
        severity: 'error',
        source: 'state',
        entityType: 'task',
        entityId: taskId,
        message: `Task ${taskId} is ${state.status} but one or more dependencies are not verified.`,
      })
    }
    if (state.status === 'verified') {
      const applicable = feature.evaluations.filter(
        (evaluation) =>
          evaluation.taskIds.length === 0 || evaluation.taskIds.includes(taskId),
      )
      const latestRuns = applicable.map((evaluation) =>
        [...props.state.evaluationRuns]
          .filter((run) => run.evaluationId === evaluation.id)
          .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))
          .at(-1),
      )
      if (
        applicable.length === 0 ||
        latestRuns.some((run) => !run || run.result !== 'pass')
      ) {
        add({
          code: FINDING_CODES.verifiedWithoutPassingEvaluation,
          severity: 'warning',
          source: 'state',
          entityType: 'task',
          entityId: taskId,
          message: `Task ${taskId} is verified without a passing pre-release evaluation.`,
          hint: 'Verification should be backed by recorded evaluation evidence.',
        })
      }
    }
  }

  for (const run of props.state.evaluationRuns) {
    if (!evaluationIds.has(run.evaluationId)) {
      add({
        code: FINDING_CODES.evaluationRunMissingReference,
        severity: 'warning',
        source: 'state',
        entityType: 'evaluation',
        entityId: run.evaluationId,
        message: `Evaluation run ${run.runId} references an evaluation that no longer exists.`,
        hint: 'Evaluation history is preserved; add a new definition rather than deleting the old one.',
      })
    }
  }
  for (const run of props.state.productionRuns) {
    if (!productionEvaluationIds.has(run.productionEvaluationId)) {
      add({
        code: FINDING_CODES.evaluationRunMissingReference,
        severity: 'warning',
        source: 'state',
        entityType: 'evaluation',
        entityId: run.productionEvaluationId,
        message: `Production run ${run.runId} references a production evaluation that no longer exists.`,
      })
    }
  }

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
