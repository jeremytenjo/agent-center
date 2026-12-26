import { isTaskCurrent } from '../../../../tasks/taskScopeVersion/taskScopeVersion'
import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import type { FeatureState } from '../../../../../schemas/state.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'

export function validateExecutionState(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}): { findings: Finding[] } {
  const { feature } = props
  const findings: Finding[] = []
  const add = (finding: Omit<Finding, 'featureId'>): void => {
    findings.push({ ...finding, featureId: feature.id })
  }
  const evaluationIds = new Set(feature.evaluations.map((evaluation) => evaluation.id))
  const productionEvaluationIds = new Set(
    feature.productionEvaluations.map((evaluation) => evaluation.id),
  )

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
      !isTaskCurrent({
        feature,
        taskId,
        taskState: state,
        planVersion: props.planVersion,
      }) &&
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

  return { findings }
}
