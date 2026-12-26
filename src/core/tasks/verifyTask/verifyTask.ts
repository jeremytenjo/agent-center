import { resolveHighRiskPaths } from '../deriveTaskRisk/deriveTaskRisk'
import { isTaskCurrent } from '../taskScopeVersion/taskScopeVersion'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { assertFeatureWritable } from '../../features/assertFeatureWritable/assertFeatureWritable'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { getTaskState } from '../getTaskState/getTaskState'
import {
  captureTaskRevision,
  checkEvaluationRuns,
  checkTaskScope,
  checkVerificationProfile,
} from './utils/verificationChecks/verificationChecks'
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
  const highRiskPaths = props.root
    ? await resolveHighRiskPaths({ root: props.root })
    : undefined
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
      const { scope } = await checkTaskScope({
        task,
        feature: props.feature,
        current,
        scopeRoot,
        root: props.root,
      })
      lastScope = scope
      const { applicable } = checkVerificationProfile({
        task,
        feature: props.feature,
        current,
        selfReview,
        allowSelfReview: props.allowSelfReview,
        reviewerModel: props.reviewerModel,
        highRiskPaths,
      })
      checkEvaluationRuns({
        task,
        state,
        applicable,
        planVersion: props.planVersion,
        taskCurrent: isTaskCurrent({
          feature: props.feature,
          taskId: task.id,
          taskState: current,
          planVersion: props.planVersion,
        }),
      })
      const { verifiedRevision } = await captureTaskRevision({
        task,
        current,
        scopeRoot,
        root: props.root,
      })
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
