import type { FeatureDefinition } from '../../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../../schemas/state.schema'
import { requireTask, nowIso, historyEntry } from '../taskLifecycleShared'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { mutateFeatureState } from '../../../repositories/stateRepository/stateRepository'
import { assertFeatureWritable } from '../../../features/assertFeatureWritable/assertFeatureWritable'
import { getTaskState } from '../../getTaskState/getTaskState'

export async function blockTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  agent: string
  reason: string
  session?: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  if (!props.reason.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A blocker reason is required.',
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
      if (current.status === 'verified') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Verified task ${task.id} cannot be blocked.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'blocked',
        blockedReason: props.reason,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'blocked',
            at,
            actor: props.agent,
            session: props.session ?? current.claimSession,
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

export async function unblockTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  agent: string
  reason?: string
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
      if (current.status !== 'blocked') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}, not blocked.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'todo',
        claimedBy: undefined,
        claimSession: undefined,
        claimedAt: undefined,
        blockedReason: undefined,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'todo',
            at,
            actor: props.agent,
            reason: props.reason ?? 'Unblocked',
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
