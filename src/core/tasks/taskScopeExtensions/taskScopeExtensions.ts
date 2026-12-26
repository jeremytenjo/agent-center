import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { TaskState } from '../../../schemas/state.schema'

type Task = FeatureDefinition['tasks'][number]

/** The task's planned files plus the files added to its scope during implementation. */
export function effectiveTaskFiles(props: {
  task: Task
  taskState: Pick<TaskState, 'scopeExtensions'>
}): Task['files'] {
  const planned = new Set(props.task.files.map((file) => file.path))
  return [
    ...props.task.files,
    ...(props.taskState.scopeExtensions ?? [])
      .filter((extension) => !planned.has(extension.path))
      .map((extension) => ({
        path: extension.path,
        operation: 'modify' as const,
        imports: [],
      })),
  ]
}

/**
 * Split out-of-scope files into those another task owns (never addable: one
 * task owns a writable file) and those the task can take on.
 */
export function classifyOutOfScopeFiles(props: {
  feature: FeatureDefinition
  taskId: string
  paths: string[]
}): { addable: string[]; ownedElsewhere: { path: string; taskId: string }[] } {
  const owners = new Map<string, string>()
  for (const task of props.feature.tasks) {
    if (task.id === props.taskId) continue
    for (const file of task.files)
      if (file.operation !== 'reuse') owners.set(file.path, task.id)
  }
  const ownedElsewhere = props.paths.flatMap((path) => {
    const taskId = owners.get(path)
    return taskId ? [{ path, taskId }] : []
  })
  return {
    addable: props.paths.filter((path) => !owners.has(path)),
    ownedElsewhere,
  }
}

/** Add files to a task's scope, recording who allowed them. */
export function extendTaskScope(props: {
  taskState: TaskState
  paths: string[]
  addedBy: string
  actor: 'human' | 'agent'
  at: string
}): TaskState {
  const existing = new Set(
    (props.taskState.scopeExtensions ?? []).map((item) => item.path),
  )
  return {
    ...props.taskState,
    scopeExtensions: [
      ...(props.taskState.scopeExtensions ?? []),
      ...props.paths
        .filter((path) => !existing.has(path))
        .map((path) => ({
          path,
          addedAt: props.at,
          addedBy: props.addedBy,
          actor: props.actor,
        })),
    ],
    scopeRequest: undefined,
  }
}
