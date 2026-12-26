import { isTaskCurrent } from '../taskScopeVersion/taskScopeVersion'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState, TaskStatus } from '../../../schemas/state.schema'
import type { TaskDefinition } from '../../../schemas/task.schema'
import { getTaskState } from '../getTaskState/getTaskState'

export type EffectiveTaskStatus = TaskStatus | 'ready'

export type TaskBlocker = {
  code: string
  message: string
  entityId?: string
}

export type TaskReadiness = {
  task: TaskDefinition
  state: TaskState
  effectiveStatus: EffectiveTaskStatus
  ready: boolean
  claimed: boolean
  staleClaim: boolean
  planConflict: boolean
  blockers: TaskBlocker[]
  dependencies: { id: string; title: string; status: EffectiveTaskStatus }[]
  parallelizable: boolean
}

export function deriveTaskReadiness(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  planApproved: boolean
  claimStaleMinutes?: number
  now?: Date
}): {
  tasks: TaskReadiness[]
  readyTasks: TaskReadiness[]
  parallelizableTasks: TaskReadiness[]
  blockers: TaskBlocker[]
} {
  const now = props.now ?? new Date()
  const staleMinutes = props.claimStaleMinutes ?? 60

  const tasks: TaskReadiness[] = props.feature.tasks.map((task) => {
    const state = getTaskState({
      feature: props.feature,
      state: props.state,
      taskId: task.id,
    })
    const blockers: TaskBlocker[] = []

    if (!props.planApproved) {
      blockers.push({
        code: 'PLAN_NOT_APPROVED',
        message: 'The current plan version has not been approved by a human.',
        entityId: props.feature.id,
      })
    }

    const current = isTaskCurrent({
      feature: props.feature,
      taskId: task.id,
      taskState: state,
      planVersion: props.planVersion,
    })
    if (!current && state.status !== 'changes_required' && state.status !== 'todo') {
      blockers.push({
        code: 'PLAN_STALE',
        message: `Task was claimed under plan ${state.planVersion}; the current plan is ${props.planVersion}.`,
        entityId: task.id,
      })
    }

    if (state.status === 'blocked') {
      blockers.push({
        code: 'TASK_BLOCKED',
        message: state.blockedReason ?? 'Task is blocked.',
        entityId: task.id,
      })
    }

    const dependencies = task.dependsOn.map((dependencyId) => {
      const dependencyTask = props.feature.tasks.find(
        (candidate) => candidate.id === dependencyId,
      )
      const dependencyState = dependencyTask
        ? getTaskState({
            feature: props.feature,
            state: props.state,
            taskId: dependencyId,
          })
        : null
      const status: EffectiveTaskStatus = dependencyState?.status ?? 'todo'
      if (!dependencyTask) {
        blockers.push({
          code: 'MISSING_DEPENDENCY',
          message: `Task depends on missing task ${dependencyId}.`,
          entityId: task.id,
        })
      } else if (status !== 'verified') {
        blockers.push({
          code: 'DEPENDENCY_NOT_VERIFIED',
          message: `Dependency ${dependencyId} is ${status}; it must be verified before this task is ready.`,
          entityId: dependencyId,
        })
      }
      return {
        id: dependencyId,
        title: dependencyTask?.title ?? dependencyId,
        status,
      }
    })

    const claimedAt = state.claimedAt ? new Date(state.claimedAt).getTime() : null
    const staleClaim =
      Boolean(claimedAt) &&
      ['in_progress', 'implemented', 'in_review'].includes(state.status) &&
      now.getTime() - (claimedAt ?? 0) > staleMinutes * 60_000

    const canClaim = state.status === 'todo' || state.status === 'changes_required'
    const ready =
      canClaim &&
      blockers.length === 0 &&
      dependencies.every((dependency) => dependency.status === 'verified')

    const effectiveStatus: EffectiveTaskStatus =
      state.status === 'todo' && ready ? 'ready' : state.status

    return {
      task,
      state,
      effectiveStatus,
      ready,
      claimed: Boolean(state.claimedBy && state.claimSession),
      staleClaim,
      planConflict: state.status !== 'todo' && !current,
      blockers,
      dependencies,
      parallelizable: false,
    }
  })

  const readyTasks = tasks.filter((task) => task.ready)
  const ownedPaths = new Map<string, string[]>()
  for (const task of readyTasks) {
    for (const file of task.task.files) {
      if (file.operation === 'reuse') continue
      ownedPaths.set(file.path, [...(ownedPaths.get(file.path) ?? []), task.task.id])
    }
  }
  const conflictPaths = new Set(
    [...ownedPaths.entries()]
      .filter(([, owners]) => owners.length > 1)
      .map(([path]) => path),
  )
  for (const task of tasks) {
    const hasConflict = task.task.files.some(
      (file) => file.operation !== 'reuse' && conflictPaths.has(file.path),
    )
    task.parallelizable = task.ready && !hasConflict && task.task.parallelizable !== false
  }

  return {
    tasks,
    readyTasks: tasks.filter((task) => task.ready),
    parallelizableTasks: tasks.filter((task) => task.parallelizable),
    blockers: tasks.flatMap((task) => task.blockers),
  }
}
