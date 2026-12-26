import { isTaskCurrent } from '../taskScopeVersion/taskScopeVersion'

import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'

import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'

import type { inspectTaskScope } from '../inspectTaskScope/inspectTaskScope'
import { settleCompletionScope } from './completionScope/completionScope'
import { resolveAutonomy } from '../../approvals/approvalAuthority/approvalAuthority'
import { DEFAULT_AUTONOMY } from '../../../schemas/autonomy.schema'
import { getTaskState } from '../getTaskState/getTaskState'
import { assertFeatureWritable } from '../../features/assertFeatureWritable/assertFeatureWritable'
import {
  historyEntry,
  nowIso,
  requireCurrentPlan,
  requireTask,
} from './taskLifecycleShared'
import { assertClaimOwner } from './taskLifecycleGuards/taskLifecycleGuards'

export async function completeTask(props: {
  feature: FeatureDefinition
  stateFile: string
  planVersion: string
  taskId: string
  agent: string
  session: string
  note?: string
  expectedRevision?: number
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
  const autonomy = props.root
    ? await resolveAutonomy({ root: props.root })
    : DEFAULT_AUTONOMY
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: async (
      state,
    ): Promise<{
      state: FeatureState
      result: { pending: string[] } | { taskState: TaskState }
    }> => {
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
      assertClaimOwner({
        taskState: current,
        taskId: task.id,
        agent: props.agent,
        session: props.session,
      })
      if (current.status !== 'in_progress') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only an in_progress task can be completed by its implementer.`,
        })
      }
      if (
        !isTaskCurrent({
          feature: props.feature,
          taskId: task.id,
          taskState: current,
          planVersion: props.planVersion,
        })
      ) {
        throw new AgentCenterError({
          code: ERROR_CODES.planStale,
          message: `Task ${task.id} was claimed under plan ${current.planVersion}, and the plan has since changed this task. Reopen it under plan ${props.planVersion}.`,
        })
      }
      const settled = await settleCompletionScope({
        feature: props.feature,
        task,
        current,
        root: props.root,
        worktreeRoot: props.worktreeRoot,
        autonomy,
        agent: props.agent,
        at,
      })
      lastScope = settled.scope
      if (settled.pending)
        return {
          state: {
            ...state,
            tasks: { ...state.tasks, [task.id]: settled.taskState },
          },
          result: { pending: settled.pending },
        }

      const nextTaskState: TaskState = {
        ...settled.taskState,
        status: 'implemented',
        completionNote: props.note,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'implemented',
            at,
            actor: props.agent,
            session: props.session,
            reason: props.note ?? 'Implementation complete',
          }),
        ],
      }
      return {
        state: {
          ...state,
          tasks: { ...state.tasks, [task.id]: nextTaskState },
        },
        result: { taskState: nextTaskState },
      }
    },
  })
  if ('pending' in mutated.result)
    throw new AgentCenterError({
      code: ERROR_CODES.taskScopeViolation,
      message: `Task ${task.id} changed files outside its declared scope: ${mutated.result.pending.join(', ')}. The person decides scope changes in this project; Agent Center asks them in the chat to allow these files. Complete the task again once they do.`,
      details: {
        taskId: task.id,
        outOfScopeFiles: mutated.result.pending,
        pending: true,
      },
    })
  return {
    state: mutated.state,
    taskState: mutated.result.taskState,
    ...(lastScope ? { scope: lastScope } : {}),
  }
}
