import { lazy } from 'react'

import { openAgentRail } from '@agent-center/modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import type { WorkspaceFeatureRoute } from '../useWorkspaceFeatureRoute/useWorkspaceFeatureRoute'

const FeatureDetailPage = lazy(() =>
  import('../../FeatureDetailPage/FeatureDetailPage').then((module) => ({
    default: module.FeatureDetailPage,
  })),
)
const FeatureHistoryPage = lazy(() =>
  import('../../FeatureHistoryPage/FeatureHistoryPage').then((module) => ({
    default: module.FeatureHistoryPage,
  })),
)

export type WorkspaceFeaturePanelProps = {
  route: WorkspaceFeatureRoute
  refreshKey: number
  onRefresh: () => void
  onProject: () => void
  navigate: (props: { to: string }) => void
}

/** The Feature panel: the routed feature's detail page or its history. */
export function WorkspaceFeaturePanel(props: WorkspaceFeaturePanelProps) {
  const { route } = props
  const featurePath = `#/features/${route.featureId}`
  return (
    <div className='p-6'>
      {route.name === 'feature-history' ? (
        <FeatureHistoryPage
          key={route.featureId}
          featureId={route.featureId}
          refreshKey={props.refreshKey}
          onBack={() =>
            props.navigate({ to: `${featurePath}/${route.from ?? 'summary'}` })
          }
        />
      ) : (
        <FeatureDetailPage
          key={route.featureId}
          featureId={route.featureId}
          tab={route.tab}
          taskFilter={route.taskFilter}
          taskId={route.taskId}
          refreshKey={props.refreshKey}
          embedded
          onRefresh={props.onRefresh}
          onBack={props.onProject}
          onAgents={openAgentRail}
          onRemoved={() => {
            props.onRefresh()
            props.onProject()
          }}
          onTabChange={(tab) => props.navigate({ to: `${featurePath}/${tab}` })}
          onHistory={(tab) =>
            props.navigate({ to: `${featurePath}/history?from=${tab}` })
          }
          onOpenTasks={(query) =>
            props.navigate({ to: `${featurePath}/tasks${query ? `?${query}` : ''}` })
          }
          onReviewTaskChange={(taskId) =>
            props.navigate({
              to: `${featurePath}/implement?task=${encodeURIComponent(taskId)}`,
            })
          }
        />
      )}
    </div>
  )
}
