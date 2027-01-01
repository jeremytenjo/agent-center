import type { Route } from '../routeContext/routeContext'
import { debugRoutes } from '../routes/debugRoutes/debugRoutes'
import { systemRoutes } from '../routes/systemRoutes/systemRoutes'
import { featureRoutes } from '../routes/featureRoutes/featureRoutes'
import { providerAccountRoutes } from '../routes/providerAccountRoutes/providerAccountRoutes'
import { agentModelRoutes } from '../routes/agentModelRoutes/agentModelRoutes'
import { agentTypeRoutes } from '../routes/agentTypeRoutes/agentTypeRoutes'
import { conversationRoutes } from '../routes/conversationRoutes/conversationRoutes'
import { messageQueueRoutes } from '../routes/messageQueueRoutes/messageQueueRoutes'
import { agentRoutes } from '../routes/agentRoutes/agentRoutes'
import { featureImplementationRoutes } from '../routes/featureImplementationRoutes/featureImplementationRoutes'
import { featureAgentRoutes } from '../routes/featureAgentRoutes/featureAgentRoutes'
import { projectRoutes } from '../routes/projectRoutes/projectRoutes'
import { projectFileRoutes } from '../routes/projectFileRoutes/projectFileRoutes'
import { workspaceRoutes } from '../routes/workspaceRoutes/workspaceRoutes'
import { contentRoutes } from '../../../modules/content/server/contentRoutes/contentRoutes'
import { handoffRoutes } from '../../../modules/handoffs/server/handoffRoutes/handoffRoutes'
import { jobRoutes } from '../../../modules/jobs/server/jobRoutes/jobRoutes'
import { scheduledAgentRoutes } from '../../../modules/scheduledAgents/server/scheduledAgentRoutes/scheduledAgentRoutes'
import { hqRoutes } from '../../../modules/hq/server/hqRoutes/hqRoutes'
import { emailRoutes } from '../../../modules/email/server/emailRoutes/emailRoutes'
import { emailDraftRoutes } from '../../../modules/email/server/emailDraftRoutes/emailDraftRoutes'
import { sourceControlRoutes } from '../routes/sourceControlRoutes/sourceControlRoutes'
import { featurePlanRoutes } from '../routes/featurePlanRoutes/featurePlanRoutes'

/**
 * Every API route, in dispatch order. Each module owns one area of the API;
 * paths in different modules never overlap, so the order only matters within
 * a module.
 */
export const apiRoutes: Route[] = [
  ...systemRoutes,
  ...debugRoutes,
  ...featureRoutes,
  ...providerAccountRoutes,
  ...agentModelRoutes,
  ...agentTypeRoutes,
  ...conversationRoutes,
  ...messageQueueRoutes,
  ...agentRoutes,
  ...featureImplementationRoutes,
  ...featureAgentRoutes,
  ...projectRoutes,
  ...projectFileRoutes,
  ...workspaceRoutes,
  ...contentRoutes,
  ...handoffRoutes,
  ...jobRoutes,
  ...scheduledAgentRoutes,
  ...hqRoutes,
  ...emailRoutes,
  ...emailDraftRoutes,
  ...sourceControlRoutes,
  ...featurePlanRoutes,
]
