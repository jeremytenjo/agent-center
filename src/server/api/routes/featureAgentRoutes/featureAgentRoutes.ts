import type { Route } from '../../routeContext/routeContext'
import { chatAgentListRoutes } from './chatAgentListRoutes/chatAgentListRoutes'
import { chatAgentRoutes } from './chatAgentRoutes/chatAgentRoutes'
import { featureAgentMessageRoutes } from './featureAgentMessageRoutes/featureAgentMessageRoutes'
import { featureAgentMediaRoutes } from './featureAgentMediaRoutes/featureAgentMediaRoutes'

export const featureAgentRoutes: Route[] = [
  ...chatAgentListRoutes,
  ...chatAgentRoutes,
  ...featureAgentMessageRoutes,
  ...featureAgentMediaRoutes,
]
