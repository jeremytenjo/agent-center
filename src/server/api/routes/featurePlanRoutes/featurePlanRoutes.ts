import type { Route } from '../../routeContext/routeContext'
import { featureApprovalRoutes } from './featureApprovalRoutes/featureApprovalRoutes'
import { featurePlanEditRoutes } from './featurePlanEditRoutes/featurePlanEditRoutes'
import { featurePendingActionRoutes } from './featurePendingActionRoutes/featurePendingActionRoutes'

export const featurePlanRoutes: Route[] = [
  ...featureApprovalRoutes,
  ...featurePlanEditRoutes,
  ...featurePendingActionRoutes,
]
