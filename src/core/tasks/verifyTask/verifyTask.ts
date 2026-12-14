import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { assertFeatureWritable } from '../../features/assertFeatureWritable/assertFeatureWritable'
import { integrateMainIntoWorktree } from '../../features/integrateMainIntoWorktree/integrateMainIntoWorktree'
import {
  captureVerifiedRevision,
  isGitWorktree,
} from '../../features/mergeGate/mergeGate'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { deriveTaskRisk } from '../deriveTaskRisk/deriveTaskRisk'
import { getTaskState } from '../getTaskState/getTaskState'
import { inspectTaskScope } from '../inspectTaskScope/inspectTaskScope'
import {
  historyEntry,
  nowIso,
  requireCurrentPlan,
  requireTask,
} from '../taskLifecycle/taskLifecycleShared'

export async function verifyTask(props: {
  feature: FeatureDefinition
  stateFile: string
  planVersion: string
  taskId: string
  reviewer: string
  reviewerModel?: string
  reviewerProvider?: string
  note?: string
  expectedRevision?: number
  allowSelfReview?: boolean
  root?: string
  worktreeRoot?: string
  now?: string
}): Promise<{
  state: FeatureState
  taskState: TaskState
  scope?: ReturnType<typeof inspectTaskScope>
}> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  const at = nowIso(props.now)
  let lastScope: ReturnType<typeof inspectTaskScope> | undefined
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: async (state) => {
      requireCurrentPlan({
        feature: props.feature,
        state,
        planVersion: props.planVersion,
      })
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({
        feature: props.feature,
        state,
        taskId: task.id,
      })
      if (current.status !== 'in_review') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only an in_review task can be verified.`,
        })
      }
      const implementer =
        [...current.history].reverse().find((entry) => entry.to === 'implemented')
          ?.actor ?? current.claimedBy
      const selfReview = Boolean(implementer && implementer === props.reviewer)
      if (!props.allowSelfReview && selfReview) {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: `Task ${task.id} cannot be verified by its implementer (${props.reviewer}). Pass --allow-self-review only when a human has explicitly accepted self-verification.`,
          details: {
            taskId: task.id,
            claimedBy: current.claimedBy,
            implementer,
          },
        })
      }
      const scopeRoot = props.worktreeRoot ?? props.root
      const scope = scopeRoot
        ? inspectTaskScope({
            root: scopeRoot,
            files: task.files,
            featureId: props.feature.id,
            featuresPath: (await resolveFeaturesRoot({ root: props.root ?? scopeRoot }))
              .featuresPath,
            ...(current.baseRevision ? { baseRevision: current.baseRevision } : {}),
            ...(current.claimChangedFiles
              ? { claimChangedFiles: current.claimChangedFiles }
              : {}),
          })
        : undefined
      lastScope = scope
      if (scope?.outOfScopeFiles.length) {
        throw new AgentCenterError({
          code: ERROR_CODES.taskScopeViolation,
          message: `Task ${task.id} cannot be verified: changed files outside its declared scope: ${scope.outOfScopeFiles.join(', ')}.`,
          details: {
            taskId: task.id,
            outOfScopeFiles: scope.outOfScopeFiles,
            allowedFiles: task.files
              .filter((file) => file.operation !== 'reuse')
              .map((file) => file.path),
          },
        })
      }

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
      const { risk } = deriveTaskRisk({ task })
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
        const selfReviewAccepted = selfReview && props.allowSelfReview === true
        if (
          !selfReviewAccepted &&
          (!current.implementationModel || !props.reviewerModel)
        ) {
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
            item.latest.planVersion !== props.planVersion ||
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
            baseRevision:
              current.implementationBaseRevision ?? current.baseRevision ?? null,
          },
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'verified',
        verifiedBy: props.reviewer,
        verifiedAt: at,
        verifiedRevision,
        ...(props.reviewerModel ? { reviewModel: props.reviewerModel } : {}),
        ...(props.reviewerProvider ? { reviewProvider: props.reviewerProvider } : {}),
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'verified',
            at,
            actor: props.reviewer,
            reason: props.note ?? 'Verification passed',
          }),
        ],
      }
      return {
        state: {
          ...state,
          tasks: { ...state.tasks, [task.id]: nextTaskState },
        },
        result: nextTaskState,
      }
    },
  })
  return {
    state: mutated.state,
    taskState: mutated.result,
    ...(lastScope ? { scope: lastScope } : {}),
  }
}
