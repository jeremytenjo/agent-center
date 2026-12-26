import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState, TaskStatus } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'

export function nowIso(value?: string): string {
  return value ?? new Date().toISOString()
}

export function historyEntry(props: {
  from: TaskStatus
  to: TaskStatus
  at: string
  actor: string
  session?: string
  reason?: string
}): TaskState['history'][number] {
  return {
    from: props.from,
    to: props.to,
    at: props.at,
    actor: props.actor,
    ...(props.session ? { session: props.session } : {}),
    ...(props.reason ? { reason: props.reason } : {}),
  }
}

export function requireTask(props: {
  feature: FeatureDefinition
  taskId: string
}): FeatureDefinition['tasks'][number] {
  const task = props.feature.tasks.find((candidate) => candidate.id === props.taskId)
  if (!task) {
    throw new AgentCenterError({
      code: ERROR_CODES.taskNotFound,
      message: `Task ${props.taskId} does not exist in feature ${props.feature.id}.`,
      details: { taskId: props.taskId, featureId: props.feature.id },
    })
  }
  return task
}

export function requireCurrentPlan(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}): void {
  const approval = resolvePlanApproval({
    feature: props.feature,
    planVersion: props.planVersion,
    approvals: props.state.plan.approvals,
    sectionApprovals: props.state.sectionApprovals,
  })
  if (!approval.approved) {
    throw new AgentCenterError({
      code: approval.stale ? ERROR_CODES.planStale : ERROR_CODES.planNotApproved,
      message: `Plan ${props.planVersion} is not approved for feature ${props.feature.id}.`,
      details: {
        featureId: props.feature.id,
        planVersion: props.planVersion,
        latestApprovedPlanVersion: props.state.plan.approvedPlanVersion,
      },
    })
  }
}
