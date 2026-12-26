import { hashContent } from '../../../../version/computePlanVersion/computePlanVersion'
import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../../../errors/AgentCenterError'
import { integrateMainIntoWorktree } from '../../../../features/integrateMainIntoWorktree/integrateMainIntoWorktree'
import {
  captureVerifiedRevision,
  isGitWorktree,
} from '../../../../features/mergeGate/mergeGate'
import { resolveFeaturesRoot } from '../../../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { deriveTaskRisk } from '../../../deriveTaskRisk/deriveTaskRisk'
import { inspectTaskScope } from '../../../inspectTaskScope/inspectTaskScope'
import { effectiveTaskFiles } from '../../../taskScopeExtensions/taskScopeExtensions'

type Task = FeatureDefinition['tasks'][number]

/** Inspects the task's changes and refuses files outside its declared scope. */
export async function checkTaskScope(props: {
  task: Task
  feature: FeatureDefinition
  current: TaskState
  scopeRoot?: string
  root?: string
}): Promise<{ scope?: ReturnType<typeof inspectTaskScope> }> {
  const { task, current, scopeRoot } = props
  const scope = scopeRoot
    ? inspectTaskScope({
        root: scopeRoot,
        files: effectiveTaskFiles({ task, taskState: current }),
        featureId: props.feature.id,
        featuresPath: (await resolveFeaturesRoot({ root: props.root ?? scopeRoot }))
          .featuresPath,
        ...(current.baseRevision ? { baseRevision: current.baseRevision } : {}),
        ...(current.claimChangedFiles
          ? { claimChangedFiles: current.claimChangedFiles }
          : {}),
      })
    : undefined
  if (scope?.outOfScopeFiles.length) {
    throw new AgentCenterError({
      code: ERROR_CODES.taskScopeViolation,
      message: `Task ${task.id} cannot be verified: changed files outside its declared scope: ${scope.outOfScopeFiles.join(', ')}.`,
      details: {
        taskId: task.id,
        outOfScopeFiles: scope.outOfScopeFiles,
        allowedFiles: effectiveTaskFiles({ task, taskState: current })
          .filter((file) => file.operation !== 'reuse')
          .map((file) => file.path),
      },
    })
  }
  return { scope }
}

/**
 * The evaluations that apply to the task, checked against its risk profile:
 * a high-risk task needs enough evaluations and a different reviewer model
 * unless a person accepted self-review.
 */
export function checkVerificationProfile(props: {
  task: Task
  feature: FeatureDefinition
  current: TaskState
  selfReview: boolean
  allowSelfReview?: boolean
  reviewerModel?: string
  /** The project's `features.highRiskPaths`; unset uses the default list. */
  highRiskPaths?: string[]
}): { applicable: FeatureDefinition['evaluations'] } {
  const { task, current } = props
  const requirementIds = new Set([
    ...task.requirementIds,
    ...props.feature.acceptanceCriteria
      .filter((criterion) => task.acceptanceCriteria.includes(criterion.id))
      .flatMap((criterion) => criterion.requirementIds),
  ])
  const taskScoped = props.feature.evaluations.filter((evaluation) =>
    evaluation.taskIds.includes(task.id),
  )
  const requirementScoped = props.feature.evaluations.filter((evaluation) =>
    evaluation.requirements.some((id) => requirementIds.has(id)),
  )
  const applicable =
    taskScoped.length > 0
      ? taskScoped
      : requirementScoped.length > 0
        ? requirementScoped
        : props.feature.evaluations
  if (applicable.length === 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.missingEvidence,
      message: `Task ${task.id} has no applicable evaluation definitions; verification requires recorded evidence.`,
      details: { taskId: task.id },
    })
  }
  const { risk } = deriveTaskRisk({ task, highRiskPaths: props.highRiskPaths })
  if (risk.level === 'high') {
    if (applicable.length < risk.minimumEvaluations) {
      throw new AgentCenterError({
        code: ERROR_CODES.verificationProfile,
        message: `High-risk task ${task.id} requires at least ${risk.minimumEvaluations} applicable evaluations; found ${applicable.length}.`,
        details: {
          taskId: task.id,
          risk,
          applicableEvaluationIds: applicable.map((item) => item.id),
        },
      })
    }
    const selfReviewAccepted = props.selfReview && props.allowSelfReview === true
    if (!selfReviewAccepted && (!current.implementationModel || !props.reviewerModel)) {
      throw new AgentCenterError({
        code: ERROR_CODES.verificationProfile,
        message: `High-risk task ${task.id} requires implementation and reviewer model metadata for model inversion.`,
        details: {
          taskId: task.id,
          risk,
          implementationModel: current.implementationModel ?? null,
          reviewerModel: props.reviewerModel ?? null,
        },
      })
    }
    if (
      !selfReviewAccepted &&
      current.implementationModel &&
      props.reviewerModel &&
      current.implementationModel.trim().toLowerCase() ===
        props.reviewerModel.trim().toLowerCase()
    ) {
      throw new AgentCenterError({
        code: ERROR_CODES.verificationProfile,
        message: `High-risk task ${task.id} must be reviewed with a different model than it was implemented with (${props.reviewerModel}).`,
        details: {
          taskId: task.id,
          risk,
          implementationModel: current.implementationModel,
          reviewerModel: props.reviewerModel,
        },
      })
    }
  }
  return { applicable }
}

/**
 * Refuses verification unless every applicable evaluation passed on the current
 * plan, or on an earlier one when neither the evaluation nor the task changed.
 */
export function checkEvaluationRuns(props: {
  task: Task
  state: FeatureState
  applicable: FeatureDefinition['evaluations']
  planVersion: string
  /** The task's scope is unchanged since its claim. */
  taskCurrent: boolean
}): void {
  const { task, state, applicable } = props
  const missingRuns = applicable
    .map((evaluation) => {
      const latest = [...state.evaluationRuns]
        .filter((run) => run.evaluationId === evaluation.id)
        .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))
        .at(-1)
      return { evaluation, latest }
    })
    .filter(
      (item) =>
        !item.latest ||
        item.latest.result !== 'pass' ||
        !runStillApplies({
          run: item.latest,
          evaluation: item.evaluation,
          planVersion: props.planVersion,
          taskCurrent: props.taskCurrent,
        }) ||
        item.latest.rubricVersions.some((version) => !version.approved),
    )
  if (missingRuns.length > 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.missingEvidence,
      message: `Task ${task.id} cannot be verified: ${missingRuns
        .map((item) => `${item.evaluation.id} (${item.latest?.result ?? 'not run'})`)
        .join(', ')}.`,
      details: {
        taskId: task.id,
        evaluations: missingRuns.map((item) => ({
          id: item.evaluation.id,
          latestResult: item.latest?.result ?? null,
        })),
      },
    })
  }
}

/**
 * Merges local main into the worktree, then records the committed revision
 * the merge gate will merge. A worktree without one cannot be verified.
 */
export async function captureTaskRevision(props: {
  task: Task
  current: TaskState
  scopeRoot?: string
  root?: string
}): Promise<{ verifiedRevision?: string }> {
  const { task, current, scopeRoot } = props
  if (scopeRoot && scopeRoot !== props.root) {
    const integration = await integrateMainIntoWorktree({
      root: props.root ?? scopeRoot,
      worktree: scopeRoot,
    })
    if (integration.blocked) {
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: `Task ${task.id} cannot be verified: ${integration.reason}`,
        details: {
          taskId: task.id,
          worktree: scopeRoot,
          integration: integration.reason,
        },
      })
    }
  }
  const revisionRoot =
    scopeRoot && isGitWorktree({ root: scopeRoot }) ? scopeRoot : undefined
  const verifiedRevision = revisionRoot
    ? captureVerifiedRevision({
        root: revisionRoot,
        task,
        baseRevision: current.implementationBaseRevision ?? current.baseRevision,
      }).revision
    : undefined
  if (revisionRoot && !verifiedRevision) {
    throw new AgentCenterError({
      code: ERROR_CODES.missingEvidence,
      message: `Task ${task.id} cannot be verified: ${scopeRoot} has no committed change to the task's files since its baseline, so no mergeable revision can be recorded. Commit the work and retry.`,
      details: {
        taskId: task.id,
        worktree: revisionRoot,
        baseRevision: current.implementationBaseRevision ?? current.baseRevision ?? null,
      },
    })
  }
  return { verifiedRevision }
}

const runStillApplies = (props: {
  run: FeatureState['evaluationRuns'][number]
  evaluation: FeatureDefinition['evaluations'][number]
  planVersion: string
  taskCurrent: boolean
}): boolean =>
  props.run.planVersion === props.planVersion ||
  (props.taskCurrent &&
    props.run.evaluationVersion === hashContent({ value: props.evaluation }))
