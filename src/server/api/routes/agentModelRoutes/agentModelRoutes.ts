import type { Route } from '../../routeContext/routeContext'

import { agentModelCatalogRoutes } from './agentModelCatalogRoutes/agentModelCatalogRoutes'
import { agentModelDefaultRoutes } from './agentModelDefaultRoutes/agentModelDefaultRoutes'
import { agentModelProviderRoutes } from './agentModelProviderRoutes/agentModelProviderRoutes'
import { agentModelEntryRoutes } from './agentModelEntryRoutes/agentModelEntryRoutes'

export const agentModelRoutes: Route[] = [
  ...agentModelCatalogRoutes,
  ...agentModelDefaultRoutes,
  ...agentModelProviderRoutes,
  ...agentModelEntryRoutes,
]
