import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import {
  FEATURE_TABS,
  type FeatureTab,
} from '@agent-center/utils/navigation/useHashRoute/useHashRoute'

export function featureTabView(props: { detail: FeatureDetailView; tab: FeatureTab }) {
  const detail = props.detail
  const feature = detail.feature
  const isDraft = detail.summary.status === 'draft'
  const visibleTabs = FEATURE_TABS.filter((tab) => !(isDraft && tab.id === 'implement'))
  const rubricComplete =
    detail.rubrics.length === 0 || detail.rubrics.every((rubric) => rubric.approved)
  const proposedDecisions = detail.decisions.filter(
    (decision) => decision.effectiveStatus === 'proposed',
  )
  const decisionComplete = proposedDecisions.length === 0
  const pendingRubrics = detail.rubrics.filter((rubric) => !rubric.approved)
  const tasksComplete =
    detail.progress.total > 0 && detail.progress.verified === detail.progress.total
  const tabStatus: Record<FeatureTab, { detail: string; complete: boolean }> = {
    summary: {
      detail: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'summary' && approval.planVersion === detail.planVersion,
      )
        ? 'Approved'
        : 'Approval pending',
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'summary' && approval.planVersion === detail.planVersion,
      ),
    },
    flow: {
      detail: `${feature.flows.length} flow${feature.flows.length === 1 ? '' : 's'}`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'flow' && approval.planVersion === detail.planVersion,
      ),
    },
    architecture: {
      detail: `${detail.repository?.plannedFiles.length ?? 0} files`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'architecture' &&
          approval.planVersion === detail.planVersion,
      ),
    },
    tasks: {
      detail: `${detail.progress.total} task${detail.progress.total === 1 ? '' : 's'}`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'tasks' && approval.planVersion === detail.planVersion,
      ),
    },
    implement: {
      detail:
        detail.progress.total === 0
          ? 'No tasks'
          : `${detail.progress.verified}/${detail.progress.total} verified`,
      complete: tasksComplete,
    },
    rubrics: {
      detail:
        detail.rubrics.length === 0
          ? 'No rubrics'
          : `${detail.rubrics.filter((rubric) => rubric.approved).length}/${detail.rubrics.length} approved`,
      complete: rubricComplete,
    },
    evals: {
      detail:
        detail.evaluations.length + detail.productionEvaluations.length === 0
          ? 'No evaluations'
          : `${detail.evaluations.length + detail.productionEvaluations.length} planned`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'evals' && approval.planVersion === detail.planVersion,
      ),
    },
    decisions: {
      detail:
        detail.decisions.length === 0
          ? 'No decisions'
          : proposedDecisions.length === 0
            ? 'All approved'
            : `${proposedDecisions.length} proposed`,
      complete: decisionComplete,
    },
  }
  const completedSections = visibleTabs.filter((tab) => tabStatus[tab.id].complete).length

  const footer: Record<
    FeatureTab,
    {
      section?: 'summary' | 'flow' | 'architecture' | 'tasks' | 'evals'
      label?: string
      prompt: string
      status?: string
      previous?: FeatureTab
      next?: FeatureTab
    }
  > = {
    summary: {
      section: 'summary',
      label: 'Summary',
      prompt: 'Confirm the summary is correct for this plan.',
      next: 'flow',
    },
    flow: {
      section: 'flow',
      label: 'Flow',
      prompt: 'Confirm the flow is correct for this plan.',
      previous: 'summary',
      next: 'architecture',
    },
    architecture: {
      section: 'architecture',
      label: 'Architecture',
      prompt: 'Confirm the planned architecture is correct for this plan.',
      previous: 'flow',
      next: 'tasks',
    },
    tasks: {
      section: 'tasks',
      label: 'Tasks',
      prompt: 'Confirm the task plan is correct for this plan.',
      previous: 'architecture',
      next: 'rubrics',
    },
    rubrics: {
      prompt: rubricComplete ? '' : 'Review each rubric and record its human approval.',
      status: tabStatus.rubrics.detail,
      previous: 'tasks',
      next: 'evals',
    },
    evals: {
      section: 'evals',
      label: 'Evals',
      prompt: 'Approve the evaluation definitions for this plan.',
      previous: 'rubrics',
      next: 'decisions',
    },
    decisions: {
      prompt: decisionComplete
        ? ''
        : 'Approve each proposed decision before implementation.',
      status: tabStatus.decisions.detail,
      previous: 'evals',
      ...(isDraft ? {} : { next: 'implement' as const }),
    },
    implement: {
      prompt: 'Verify each task to complete the feature.',
      status: tabStatus.implement.detail,
      previous: 'decisions',
    },
  }
  const activeFooter = footer[props.tab]

  return {
    rubricComplete,
    proposedDecisions,
    decisionComplete,
    pendingRubrics,
    tabStatus,
    completedSections,
    activeFooter,
    visibleTabs,
    isDraft,
  }
}
