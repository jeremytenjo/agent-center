import type { TaskStatus } from '../../../schemas/state.schema'
import type {
  TaskBlocker,
  TaskReadiness,
} from '../deriveTaskReadiness/deriveTaskReadiness'

export function calculateTaskProgress(props: {
  readiness: TaskReadiness[]
  planApproved: boolean
}): {
  total: number
  counts: Record<TaskStatus | 'ready', number>
  verified: number
  percentVerified: number
  percentInFlight: number
  blockers: TaskBlocker[]
  active: TaskReadiness[]
} {
  const counts: Record<TaskStatus | 'ready', number> = {
    todo: 0,
    ready: 0,
    in_progress: 0,
    implemented: 0,
    in_review: 0,
    verified: 0,
    blocked: 0,
    changes_required: 0,
  }
  for (const task of props.readiness) counts[task.effectiveStatus] += 1

  const total = props.readiness.length
  const verified = counts.verified
  const inFlight = counts.in_progress + counts.implemented + counts.in_review
  const blockers = props.readiness.flatMap((task) => task.blockers)
  const uniqueBlockers = blockers.filter(
    (blocker, index, all) =>
      all.findIndex(
        (candidate) =>
          candidate.code === blocker.code &&
          candidate.entityId === blocker.entityId &&
          candidate.message === blocker.message,
      ) === index,
  )

  return {
    total,
    counts,
    verified,
    percentVerified: total === 0 ? 0 : Math.round((verified / total) * 100),
    percentInFlight: total === 0 ? 0 : Math.round(((verified + inFlight) / total) * 100),
    blockers: uniqueBlockers,
    active: props.readiness.filter((task) =>
      ['in_progress', 'implemented', 'in_review', 'changes_required'].includes(
        task.effectiveStatus,
      ),
    ),
  }
}
