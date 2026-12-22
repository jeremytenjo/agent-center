import { useEffect, useState } from 'react'
import useSWR from 'swr'

import type { Route } from '@agent-center/utils/navigation/useHashRoute/useHashRoute'
import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { apiGet } from '@agent-center/utils/api/api/api'
import {
  selectWorkspace,
  type WorkspaceSummary,
  type WorkspacesResponse,
} from '@agent-center/modules/workspace/lib/workspaceServers/workspaceServers'

export type WorkspaceFeatureRoute = Extract<
  Route,
  { name: 'feature' | 'feature-history' }
>

const featureBranch = (featureId: string): string => `ac/${featureId}/feature`

/**
 * The feature shown in the Feature panel: the routed feature, or the feature
 * whose branch the active workspace has checked out. Routing to a feature
 * selects the workspace on its branch.
 */
export function useWorkspaceFeatureRoute(props: {
  featureRoute: WorkspaceFeatureRoute | undefined
  workspaces: WorkspacesResponse | undefined
  activeWorkspace: WorkspaceSummary | undefined
  workspaceId: string
  refreshKey: number
}) {
  const [lastFeatureRoute, setLastFeatureRoute] = useState(props.featureRoute)
  useEffect(() => {
    if (props.featureRoute) setLastFeatureRoute(props.featureRoute)
  }, [props.featureRoute])

  const workspaceFeatureId = props.activeWorkspace?.branch?.match(
    /^ac\/([a-z0-9-]+)\/feature$/,
  )?.[1]
  const requestedFeatureRoute =
    props.featureRoute ??
    (lastFeatureRoute?.featureId === workspaceFeatureId
      ? lastFeatureRoute
      : workspaceFeatureId
        ? {
            name: 'feature' as const,
            featureId: workspaceFeatureId,
            tab: 'summary' as const,
          }
        : undefined)
  const featureRoute =
    requestedFeatureRoute &&
    props.activeWorkspace?.branch === featureBranch(requestedFeatureRoute.featureId)
      ? requestedFeatureRoute
      : undefined
  const featurePath = featureRoute
    ? `/api/features/${encodeURIComponent(featureRoute.featureId)}`
    : null
  const { data: selectedFeature } = useSWR<{ feature: FeatureDetailView }>(
    featurePath ? [featurePath, props.refreshKey] : null,
    ([path]: [string, number]) => apiGet({ path }),
    // Same key as the feature page's resource, which live events keep fresh.
  )

  useEffect(() => {
    if (!props.featureRoute || !props.workspaces) return
    const workspace = props.workspaces.workspaces.find(
      (item) => item.branch === featureBranch(props.featureRoute?.featureId ?? ''),
    )
    if (workspace && workspace.id !== props.workspaceId) void selectWorkspace(workspace)
  }, [props.featureRoute?.featureId, props.workspaces, props.workspaceId])

  return { featureRoute, selectedFeature }
}
