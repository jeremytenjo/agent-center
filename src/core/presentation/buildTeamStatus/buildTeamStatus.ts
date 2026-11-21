import type { FeatureSummaryView } from '../buildFeatureViews/buildFeatureViews'

export type TeamStatusReason = {
  code: string
  message: string
  entityIds: string[]
}

export type TeamStatusFeature = {
  featureId: string
  title: string
  status: string
  approval: 'approved' | 'stale' | 'pending'
  verifiedTasks: number
  totalTasks: number
  reasons: TeamStatusReason[]
}

export type TeamStatus = {
  generatedAt: string
  totals: {
    features: number
    needsAttention: number
    invalid: number
    verifiedTasks: number
    totalTasks: number
  }
  needsAttention: TeamStatusFeature[]
  clear: TeamStatusFeature[]
  invalid: { featureId: string; messages: string[] }[]
}

function plural(props: { count: number; singular: string; plural: string }): string {
  return `${props.count} ${props.count === 1 ? props.singular : props.plural}`
}

function resolveApprovalState(props: {
  feature: FeatureSummaryView
}): TeamStatusFeature['approval'] {
  if (props.feature.approval.approved) return 'approved'
  return props.feature.approval.stale ? 'stale' : 'pending'
}

function collectEntityIds(props: { entityIds: (string | undefined)[] }): string[] {
  return props.entityIds.filter((entityId): entityId is string => Boolean(entityId))
}

function deriveReasons(props: { feature: FeatureSummaryView }): TeamStatusReason[] {
  const reasons: TeamStatusReason[] = []
  const approval = resolveApprovalState({ feature: props.feature })

  if (approval === 'pending') {
    reasons.push({
      code: 'PLAN_NOT_APPROVED',
      message: 'Plan has not been approved by a human.',
      entityIds: [],
    })
  }

  if (approval === 'stale') {
    const changedSections = props.feature.approval.changedSections
    reasons.push({
      code: 'PLAN_STALE',
      message:
        changedSections.length > 0
          ? `Plan changed since approval: ${changedSections.join(', ')}.`
          : 'Plan changed since approval.',
      entityIds: [],
    })
  }

  const errors = props.feature.blockers.filter((blocker) => blocker.severity === 'error')
  if (errors.length > 0) {
    reasons.push({
      code: 'VALIDATION_ERRORS',
      message: `${plural({ count: errors.length, singular: 'validation error', plural: 'validation errors' })}: ${errors
        .map((error) => error.message)
        .join(' ')}`,
      entityIds: collectEntityIds({ entityIds: errors.map((error) => error.entityId) }),
    })
  }

  const taskBlockers = props.feature.blockers.filter(
    (blocker) => blocker.severity === 'warning',
  )
  if (taskBlockers.length > 0) {
    reasons.push({
      code: 'TASK_BLOCKERS',
      message: `${plural({
        count: taskBlockers.length,
        singular: 'task blocker',
        plural: 'task blockers',
      })}: ${taskBlockers.map((blocker) => blocker.message).join(' ')}`,
      entityIds: collectEntityIds({
        entityIds: taskBlockers.map((blocker) => blocker.entityId),
      }),
    })
  }

  const counts = props.feature.taskProgress.counts

  if (counts.changes_required > 0) {
    reasons.push({
      code: 'TASK_CHANGES_REQUIRED',
      message: `${plural({
        count: counts.changes_required,
        singular: 'task needs',
        plural: 'tasks need',
      })} changes after review.`,
      entityIds: [],
    })
  }

  if (counts.in_review > 0) {
    reasons.push({
      code: 'TASK_IN_REVIEW',
      message: `${plural({
        count: counts.in_review,
        singular: 'task is',
        plural: 'tasks are',
      })} waiting for review.`,
      entityIds: [],
    })
  }

  if (props.feature.latestEvaluation.hasCriticalFailure) {
    reasons.push({
      code: 'EVALUATION_CRITICAL',
      message: 'Latest evaluation has a critical failure.',
      entityIds: [],
    })
  }

  return reasons
}

function buildTeamStatusFeature(props: {
  feature: FeatureSummaryView
}): TeamStatusFeature {
  return {
    featureId: props.feature.id,
    title: props.feature.title,
    status: props.feature.status,
    approval: resolveApprovalState({ feature: props.feature }),
    verifiedTasks: props.feature.taskProgress.verified,
    totalTasks: props.feature.taskProgress.total,
    reasons: deriveReasons({ feature: props.feature }),
  }
}

export function buildTeamStatus(props: {
  features: FeatureSummaryView[]
  invalid: { featureId: string; diagnostics: { message: string }[] }[]
  now?: Date
}): { status: TeamStatus } {
  const features = props.features
    .map((feature) => buildTeamStatusFeature({ feature }))
    .sort(
      (left, right) =>
        right.reasons.length - left.reasons.length ||
        left.title.localeCompare(right.title),
    )
  const needsAttention = features.filter((feature) => feature.reasons.length > 0)
  const clear = features.filter((feature) => feature.reasons.length === 0)
  const verifiedTasks = features.reduce((sum, feature) => sum + feature.verifiedTasks, 0)
  const totalTasks = features.reduce((sum, feature) => sum + feature.totalTasks, 0)

  return {
    status: {
      generatedAt: (props.now ?? new Date()).toISOString(),
      totals: {
        features: features.length,
        needsAttention: needsAttention.length,
        invalid: props.invalid.length,
        verifiedTasks,
        totalTasks,
      },
      needsAttention,
      clear,
      invalid: props.invalid.map((feature) => ({
        featureId: feature.featureId,
        messages: feature.diagnostics.map((diagnostic) => diagnostic.message),
      })),
    },
  }
}
