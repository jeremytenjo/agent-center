import type { Decision } from '../../../schemas/decision.schema'
import type { RubricCriterion } from '../../../schemas/evaluation.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import type { TaskDefinition } from '../../../schemas/task.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'
import { resolveDecisions } from '../../decisions/resolveDecisions/resolveDecisions'
import { resolveRubrics } from '../../rubrics/resolveRubrics/resolveRubrics'
import { deriveTaskReadiness } from '../../tasks/deriveTaskReadiness/deriveTaskReadiness'
import {
  buildTaskStopPolicy,
  type TaskStopPolicy,
} from '../buildTaskStopPolicy/buildTaskStopPolicy'

export type TaskContextPackage = {
  packageVersion: 1
  generatedFor: {
    featureId: string
    taskId: string
    planVersion: string
    planApproved: boolean
    taskStatus: string
  }
  feature: {
    id: string
    title: string
    status: string
    description: string
    problem: string
    targetUsers: string[]
    desiredOutcome: string
    userNeeds: FeatureDefinition['discovery']['userNeeds']
    successMetrics: FeatureDefinition['discovery']['successMetrics']
    businessOutcomes: FeatureDefinition['discovery']['businessOutcomes']
    constraints: string[]
    nonGoals: string[]
    assumptions: FeatureDefinition['discovery']['assumptions']
  }
  task: TaskDefinition & {
    status: string
    blockers: { code: string; message: string; entityId?: string }[]
  }
  dependencies: {
    id: string
    title: string
    status: string
    description: string
  }[]
  acceptanceCriteria: FeatureDefinition['acceptanceCriteria']
  requirements: FeatureDefinition['requirements']
  screens: FeatureDefinition['screens']
  files: TaskDefinition['files']
  decisions: {
    decision: Decision
    effectiveStatus: string
    approvedBy?: string
    approvedAt?: string
  }[]
  rubricCriteria: {
    rubricId: string
    rubricVersion: number
    rubricApproved: boolean
    criterion: RubricCriterion
  }[]
  evaluations: FeatureDefinition['evaluations']
  figma: {
    feature?: FeatureDefinition['figma']
    task?: TaskDefinition['figma']
    screens: FeatureDefinition['screens']
  }
  repositoryConstraints: string[]
  repositoryFiles: {
    planned: TaskDefinition['files']
  }
  planNotes?: string
  stopPolicy: TaskStopPolicy
}

export function buildTaskContext(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  taskId: string
  allowUnapproved?: boolean
  /** The project's `features.highRiskPaths`; unset uses the default list. */
  highRiskPaths?: string[]
}): { context: TaskContextPackage } {
  const {
    task,
    evaluations,
    planApproval,
    taskReadiness,
    taskState,
    userNeedIds,
    requirementIds,
    relevantDecisions,
    rubricCriteria,
  } = resolveTaskContext(props)

  const dependencies = task.dependsOn
    .map((dependencyId) => {
      const dependency = props.feature.tasks.find(
        (candidate) => candidate.id === dependencyId,
      )
      const dependencyState = props.state.tasks[dependencyId]
      return {
        id: dependencyId,
        title: dependency?.title ?? dependencyId,
        status: dependencyState?.status ?? 'todo',
        description: dependency?.description ?? '',
      }
    })
    .sort((left, right) => left.id.localeCompare(right.id))

  const screens = props.feature.screens
    .filter(
      (screen) =>
        task.screenIds.includes(screen.id) ||
        evaluations.some(
          (evaluation) => evaluation.figma?.nodeId === screen.figma?.nodeId,
        ),
    )
    .sort((left, right) => left.id.localeCompare(right.id))

  const { stopPolicy } = buildTaskStopPolicy({
    feature: props.feature,
    state: props.state,
    planVersion: props.planVersion,
    taskId: task.id,
    highRiskPaths: props.highRiskPaths,
  })

  const context: TaskContextPackage = {
    packageVersion: 1,
    generatedFor: {
      featureId: props.feature.id,
      taskId: task.id,
      planVersion: props.planVersion,
      planApproved: planApproval.approved,
      taskStatus: taskReadiness?.effectiveStatus ?? taskState.status,
    },
    feature: {
      id: props.feature.id,
      title: props.feature.title,
      status: props.feature.status,
      description: props.feature.description,
      problem: props.feature.discovery.problem,
      targetUsers: props.feature.discovery.targetUsers,
      desiredOutcome: props.feature.discovery.desiredOutcome,
      userNeeds: props.feature.discovery.userNeeds
        .filter((need) => userNeedIds.size === 0 || userNeedIds.has(need.id))
        .sort((left, right) => left.id.localeCompare(right.id)),
      successMetrics: props.feature.discovery.successMetrics
        .slice()
        .sort((left, right) => left.id.localeCompare(right.id)),
      businessOutcomes: props.feature.discovery.businessOutcomes
        .slice()
        .sort((left, right) => left.id.localeCompare(right.id)),
      constraints: props.feature.discovery.constraints,
      nonGoals: props.feature.discovery.nonGoals,
      assumptions: props.feature.discovery.assumptions
        .filter((assumption) => assumption.status === 'unvalidated')
        .sort((left, right) => left.id.localeCompare(right.id)),
    },
    task: {
      ...task,
      status: taskReadiness?.effectiveStatus ?? taskState.status,
      blockers: taskReadiness?.blockers ?? [],
    },
    dependencies,
    acceptanceCriteria: props.feature.acceptanceCriteria
      .filter((criterion) => task.acceptanceCriteria.includes(criterion.id))
      .sort((left, right) => left.id.localeCompare(right.id)),
    requirements: props.feature.requirements
      .filter((requirement) => requirementIds.has(requirement.id))
      .sort((left, right) => left.id.localeCompare(right.id)),
    screens,
    files: task.files,
    decisions: relevantDecisions,
    rubricCriteria,
    evaluations,
    figma: {
      feature: props.feature.figma,
      task: task.figma,
      screens,
    },
    repositoryConstraints: props.feature.repositoryConstraints,
    repositoryFiles: {
      planned: task.files,
    },
    ...(planApproval.currentApproval?.note
      ? { planNotes: planApproval.currentApproval.note }
      : {}),
    stopPolicy,
  }

  return { context }
}

function resolveTaskContext(props: Parameters<typeof buildTaskContext>[0]) {
  const task = props.feature.tasks.find((candidate) => candidate.id === props.taskId)
  if (!task) {
    throw new AgentCenterError({
      code: ERROR_CODES.taskNotFound,
      message: `Task ${props.taskId} does not exist in feature ${props.feature.id}.`,
      details: { taskId: props.taskId, featureId: props.feature.id },
    })
  }

  const planApproval = resolvePlanApproval({
    feature: props.feature,
    planVersion: props.planVersion,
    approvals: props.state.plan.approvals,
    sectionApprovals: props.state.sectionApprovals,
  })
  if (!planApproval.approved && !props.allowUnapproved) {
    throw new AgentCenterError({
      code: ERROR_CODES.planNotApproved,
      message: `Cannot build an implementation context for ${props.taskId}: plan ${props.planVersion} is not approved.`,
      details: {
        featureId: props.feature.id,
        taskId: props.taskId,
        planVersion: props.planVersion,
      },
    })
  }

  const readiness = deriveTaskReadiness({
    feature: props.feature,
    state: props.state,
    planVersion: props.planVersion,
    planApproved: planApproval.approved,
  })
  const taskReadiness = readiness.tasks.find(
    (candidate) => candidate.task.id === props.taskId,
  )
  const taskState = taskReadiness?.state ?? {
    status: 'todo' as const,
    updatedAt: '1970-01-01T00:00:00.000Z',
    history: [],
  }

  const requirementIds = new Set([
    ...task.requirementIds,
    ...props.feature.acceptanceCriteria
      .filter((criterion) => task.acceptanceCriteria.includes(criterion.id))
      .flatMap((criterion) => criterion.requirementIds),
  ])
  const userNeedIds = new Set(
    props.feature.requirements
      .filter((requirement) => requirementIds.has(requirement.id))
      .flatMap((requirement) => requirement.userNeedIds),
  )

  const rubrics = resolveRubrics({ feature: props.feature, state: props.state })
  const applicableCriterionIds = new Set(task.rubricCriteria)
  if (applicableCriterionIds.size === 0) {
    for (const rubric of rubrics.rubrics) {
      for (const criterion of rubric.criteria) {
        if (
          criterion.critical ||
          criterion.requirementIds.some((id) => requirementIds.has(id))
        ) {
          applicableCriterionIds.add(criterion.id)
        }
      }
    }
  }
  const rubricCriteria = rubrics.rubrics.flatMap((rubric) =>
    rubric.criteria
      .filter((criterion) => applicableCriterionIds.has(criterion.id))
      .map((criterion) => ({
        rubricId: rubric.rubric.id,
        rubricVersion: rubric.rubric.version,
        rubricApproved: rubric.approved,
        criterion,
      })),
  )

  const decisions = resolveDecisions({ feature: props.feature, state: props.state })
  const relevantDecisions = decisions.decisions
    .filter(
      (resolved) =>
        task.decisionIds.includes(resolved.decision.id) ||
        resolved.decision.affectedTaskIds.includes(task.id) ||
        resolved.decision.affectedRequirementIds.some((id) => requirementIds.has(id)),
    )
    .sort((left, right) => left.decision.id.localeCompare(right.decision.id))
    .map((resolved) => ({
      decision: resolved.decision,
      effectiveStatus: resolved.effectiveStatus,
      ...(resolved.approval
        ? {
            approvedBy: resolved.approval.approvedBy,
            approvedAt: resolved.approval.approvedAt,
          }
        : {}),
    }))

  const evaluations = props.feature.evaluations
    .filter(
      (evaluation) =>
        evaluation.taskIds.includes(task.id) ||
        evaluation.requirements.some((id) => requirementIds.has(id)),
    )
    .sort((left, right) => left.id.localeCompare(right.id))
  return {
    task,
    evaluations,
    planApproval,
    taskReadiness,
    taskState,
    userNeedIds,
    requirementIds,
    relevantDecisions,
    rubricCriteria,
  }
}
