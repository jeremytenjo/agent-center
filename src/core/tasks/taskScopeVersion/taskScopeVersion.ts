import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { TaskState } from '../../../schemas/state.schema'
import { hashContent } from '../../version/computePlanVersion/computePlanVersion'

/**
 * Hash of what one task is built against: its own definition and the
 * requirements, acceptance criteria and decisions it references. A claim stays
 * valid while this is unchanged, so editing another task or section does not
 * strand work in progress.
 */
export function taskScopeVersion(props: {
  feature: FeatureDefinition
  taskId: string
}): string | undefined {
  const task = props.feature.tasks.find((candidate) => candidate.id === props.taskId)
  if (!task) return undefined
  return hashContent({
    value: {
      task,
      requirements: props.feature.requirements.filter((item) =>
        task.requirementIds.includes(item.id),
      ),
      acceptanceCriteria: props.feature.acceptanceCriteria.filter((item) =>
        task.acceptanceCriteria.includes(item.id),
      ),
      decisions: props.feature.decisions.filter((item) =>
        task.decisionIds.includes(item.id),
      ),
    },
  })
}

/**
 * Whether a claimed or finished task still matches the current plan: claimed
 * under this plan version, or under an earlier one whose task scope is unchanged.
 * Claims recorded before scope versions existed only match their plan version.
 */
export function isTaskCurrent(props: {
  feature: FeatureDefinition
  taskId: string
  taskState: Pick<TaskState, 'planVersion' | 'scopeVersion'>
  planVersion: string
}): boolean {
  const { taskState } = props
  if (!taskState.planVersion || taskState.planVersion === props.planVersion) return true
  if (!taskState.scopeVersion) return false
  return (
    taskState.scopeVersion ===
    taskScopeVersion({ feature: props.feature, taskId: props.taskId })
  )
}
