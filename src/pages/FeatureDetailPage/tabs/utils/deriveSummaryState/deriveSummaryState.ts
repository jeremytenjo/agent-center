import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'

export function deriveSummaryState(props: { detail: FeatureDetailView }): {
  status: string
  nextReadyTask: FeatureDetailView['tasks'][number] | undefined
  readyCount: number
  blockedTaskCount: number
  criticalAssumptions: FeatureDetailView['feature']['discovery']['assumptions']
} {
  const readyTasks = props.detail.tasks.filter((task) => task.ready)
  const blockedTaskCount = props.detail.tasks.filter(
    (task) => task.effectiveStatus === 'blocked',
  ).length
  const activeCount = props.detail.tasks.filter((task) =>
    ['in_progress', 'implemented', 'in_review', 'changes_required'].includes(
      task.effectiveStatus,
    ),
  ).length
  const execution =
    props.detail.progress.total === 0
      ? 'No tasks planned'
      : props.detail.progress.verified === props.detail.progress.total
        ? 'Verification complete'
        : activeCount > 0 || props.detail.progress.verified > 0
          ? 'Execution in progress'
          : blockedTaskCount > 0 || props.detail.validation.blocking
            ? readyTasks.length > 0
              ? 'Execution partly blocked'
              : 'Execution blocked'
            : readyTasks.length > 0
              ? 'Execution not started'
              : 'Execution waiting'
  const plan = props.detail.summary.approval.approved
    ? 'Plan approved'
    : props.detail.summary.approval.stale
      ? 'Plan approval stale'
      : 'Plan awaiting approval'

  return {
    status: `${plan} · ${execution}`,
    nextReadyTask: readyTasks[0],
    readyCount: readyTasks.length,
    blockedTaskCount,
    criticalAssumptions: props.detail.feature.discovery.assumptions.filter(
      (assumption) => assumption.impact === 'critical',
    ),
  }
}
