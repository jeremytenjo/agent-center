import type { FeatureDefinition } from '../../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../../schemas/state.schema'
import { requireTask, nowIso, historyEntry } from '../taskLifecycleShared'
import { mutateFeatureState } from '../../../repositories/stateRepository/stateRepository'
import { assertFeatureWritable } from '../../../features/assertFeatureWritable/assertFeatureWritable'
import { getTaskState } from '../../getTaskState/getTaskState'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'

export async function startReview(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  reviewer: string
  session?: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  const at = nowIso(props.now)
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({
        feature: props.feature,
        state,
        taskId: task.id,
      })
      if (current.status !== 'implemented') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only implemented tasks can enter review.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'in_review',
        reviewedBy: props.reviewer,
        reviewSession: props.session,
        reviewedAt: at,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'in_review',
            at,
            actor: props.reviewer,
            session: props.session,
            reason: 'Review started',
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
  return { state: mutated.state, taskState: mutated.result }
}

export async function reworkTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  reviewer: string
  reason: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  if (!props.reason.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A changes-required reason is required.',
    })
  }
  const at = nowIso(props.now)
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({
        feature: props.feature,
        state,
        taskId: task.id,
      })
      if (current.status !== 'in_review') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only an in_review task can be sent back for changes.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'changes_required',
        changesRequiredReason: props.reason,
        claimedBy: undefined,
        claimSession: undefined,
        claimedAt: undefined,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'changes_required',
            at,
            actor: props.reviewer,
            reason: props.reason,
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
  return { state: mutated.state, taskState: mutated.result }
}

export async function reopenTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  actor: string
  reason: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  if (!props.reason.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A reopen reason is required.',
    })
  }
  const at = nowIso(props.now)
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      // Intentionally does not require the current plan approval: reopening is how a
      // plan change invalidates work that was completed or verified under the old plan.
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({
        feature: props.feature,
        state,
        taskId: task.id,
      })
      if (!['implemented', 'in_review', 'verified'].includes(current.status)) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only completed or verified work can be reopened.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'changes_required',
        changesRequiredReason: props.reason,
        claimedBy: undefined,
        claimSession: undefined,
        claimedAt: undefined,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'changes_required',
            at,
            actor: props.actor,
            reason: props.reason,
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
  return { state: mutated.state, taskState: mutated.result }
}
