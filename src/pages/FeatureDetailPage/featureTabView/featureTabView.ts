import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import {
  FEATURE_TABS,
  type FeatureTab,
} from '../../../app/routing/useHashRoute/useHashRoute'
import { tabFooters } from './utils/tabFooters/tabFooters'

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
      detail: detail.sectionStatus.summary ? 'Approved' : 'Approval pending',
      complete: Boolean(detail.sectionStatus.summary),
    },
    flow: {
      detail: `${feature.flows.length} flow${feature.flows.length === 1 ? '' : 's'}`,
      complete: Boolean(detail.sectionStatus.flow),
    },
    architecture: {
      detail: `${detail.repository?.plannedFiles.length ?? 0} files`,
      complete: Boolean(detail.sectionStatus.architecture),
    },
    tasks: {
      detail: `${detail.progress.total} task${detail.progress.total === 1 ? '' : 's'}`,
      complete: Boolean(detail.sectionStatus.tasks),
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
      complete: Boolean(detail.sectionStatus.evals),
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

  const { footer } = tabFooters({ rubricComplete, decisionComplete, isDraft, tabStatus })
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
