import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'

import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'

import { inspectTaskScope } from '../inspectTaskScope/inspectTaskScope'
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
      if (current.planVersion && current.planVersion !== props.planVersion) {
        throw new AgentCenterError({
          code: ERROR_CODES.planStale,
          message: `Task ${task.id} was claimed under plan ${current.planVersion}; the current plan is ${props.planVersion}.`,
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
          message: `Task ${task.id} changed files outside its declared scope: ${scope.outOfScopeFiles.join(', ')}.`,
          details: {
            taskId: task.id,
            outOfScopeFiles: scope.outOfScopeFiles,
            allowedFiles: task.files
              .filter((file) => file.operation !== 'reuse')
              .map((file) => file.path),
          },
        })
      }

      const nextTaskState: TaskState = {
        ...current,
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
