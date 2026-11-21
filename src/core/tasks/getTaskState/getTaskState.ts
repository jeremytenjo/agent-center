import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../schemas/state.schema'

const DEFAULT_TASK_STATE_TIME = '1970-01-01T00:00:00.000Z'

export function getTaskState(props: {
  feature: FeatureDefinition
  state: FeatureState
  taskId: string
}): TaskState {
  return (
    props.state.tasks[props.taskId] ?? {
      status: 'todo',
      updatedAt: props.feature.metadata.updatedAt ?? DEFAULT_TASK_STATE_TIME,
      history: [],
    }
  )
}
