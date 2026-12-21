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
