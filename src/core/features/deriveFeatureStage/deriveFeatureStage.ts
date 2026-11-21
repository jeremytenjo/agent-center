import type { FeatureDefinition, FeatureStatus } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import type { TaskReadiness } from '../../tasks/deriveTaskReadiness/deriveTaskReadiness'

export function deriveFeatureStage(props: {
  feature: FeatureDefinition
  planApproved: boolean
  rubricsApproved: boolean
  decisionsApproved: boolean
  flowApproved: boolean
  architectureApproved: boolean
  tasksApproved: boolean
  evalsApproved: boolean
  summaryApproved: boolean
  tasks: TaskReadiness[]
  mergeStatus?: 'merged' | 'unmerged' | 'unknown'
  verificationCurrent?: boolean
  archived?: boolean
}): FeatureStatus | 'archived' {
  if (props.archived) return 'archived'
  const statuses = props.tasks.map((task) => task.effectiveStatus)
  const allVerified =
    statuses.length > 0 && statuses.every((status) => status === 'verified')

  if (
    !props.planApproved ||
    !props.rubricsApproved ||
    !props.decisionsApproved ||
    !props.flowApproved ||
    !props.architectureApproved ||
    !props.tasksApproved ||
    !props.evalsApproved ||
    !props.summaryApproved
  ) {
    return 'draft'
  }
  if (allVerified) {
    if (props.verificationCurrent !== true) return 'review'
    return props.mergeStatus === 'merged' ? 'completed' : 'verified'
  }
  if (statuses.some((status) => status === 'in_progress')) return 'in_progress'
  if (statuses.some((status) => status === 'implemented' || status === 'in_review'))
    return 'review'
  if (statuses.some((status) => status === 'blocked' || status === 'changes_required')) {
    return 'in_progress'
  }
  return 'ready'
}

/** Archive is recorded execution state; it wins over every derived stage. */
export const isFeatureArchived = (state: Pick<FeatureState, 'archive'>): boolean =>
  Boolean(state.archive?.archivedAt)
