import type { Route } from '../../routeContext/routeContext'
import { featureApprovalRoutes } from './featureApprovalRoutes/featureApprovalRoutes'
import { featurePlanEditRoutes } from './featurePlanEditRoutes/featurePlanEditRoutes'

export const featurePlanRoutes: Route[] = [
  ...featureApprovalRoutes,
  ...featurePlanEditRoutes,
]
