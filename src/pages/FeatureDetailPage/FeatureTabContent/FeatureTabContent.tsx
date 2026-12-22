import { Suspense, lazy } from 'react'

import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import type { FeatureTab } from '@agent-center/utils/navigation/useHashRoute/useHashRoute'
import { DecisionsTab } from '../tabs/DecisionsTab/DecisionsTab'
import { EvalsTab } from '../tabs/EvalsTab/EvalsTab'
import { ImplementTab } from '../tabs/ImplementTab/ImplementTab'
import { RubricsTab } from '../tabs/RubricsTab/RubricsTab'
import { SummaryTab } from '../tabs/SummaryTab/SummaryTab'
import { TabLoadingSkeleton } from '../FeatureDetailSkeleton/FeatureDetailSkeleton'

const FlowTab = lazy(() =>
  import('../tabs/FlowTab/FlowTab').then((module) => ({ default: module.FlowTab })),
)
const ArchitectureTab = lazy(() =>
  import('../tabs/ArchitectureTab/ArchitectureTab').then((module) => ({
    default: module.ArchitectureTab,
  })),
)
const TasksTab = lazy(() =>
  import('../tabs/TasksTab/TasksTab').then((module) => ({ default: module.TasksTab })),
)

export type FeatureTabContentProps = {
  tab: FeatureTab
  detail: FeatureDetailView
  isDraft: boolean
  taskFilter?: 'ready' | 'blocked'
  taskId?: string
  onRefresh: () => void
  onTabChange: (tab: FeatureTab) => void
  onOpenTasks: (query?: string) => void
  onReviewTaskChange: (taskId: string) => void
  onAgents: () => void
}

/** The selected feature detail tab; the graph-heavy tabs load on first use. */
export function FeatureTabContent(props: FeatureTabContentProps) {
  const { detail, tab } = props
  return (
    <Suspense fallback={<TabLoadingSkeleton tab={tab} />}>
      {tab === 'summary' ? (
        <SummaryTab
          detail={detail}
          onRefresh={props.onRefresh}
          onOpenTasks={props.onOpenTasks}
        />
      ) : null}
      {tab === 'flow' ? <FlowTab detail={detail} /> : null}
      {tab === 'architecture' ? (
        <ArchitectureTab detail={detail} onRefresh={props.onRefresh} />
      ) : null}
      {tab === 'tasks' ? (
        <TasksTab
          detail={detail}
          filter={props.taskFilter}
          taskId={props.taskId}
          onClearFilter={() => props.onOpenTasks()}
          onRefresh={props.onRefresh}
          onAgents={props.onAgents}
        />
      ) : null}
      {tab === 'rubrics' ? (
        <RubricsTab
          detail={detail}
          onRefresh={props.onRefresh}
          onNext={() => props.onTabChange('evals')}
        />
      ) : null}
      {tab === 'evals' ? <EvalsTab detail={detail} onRefresh={props.onRefresh} /> : null}
      {tab === 'decisions' ? (
        <DecisionsTab
          detail={detail}
          onRefresh={props.onRefresh}
          onNext={() => {
            if (!props.isDraft) props.onTabChange('implement')
          }}
        />
      ) : null}
      {tab === 'implement' && !props.isDraft ? (
        <ImplementTab
          detail={detail}
          taskId={props.taskId}
          onTaskChange={props.onReviewTaskChange}
          onOpenTask={(taskId) => props.onOpenTasks(`task=${encodeURIComponent(taskId)}`)}
          onOpenEvaluations={() => props.onTabChange('evals')}
        />
      ) : null}
    </Suspense>
  )
}
