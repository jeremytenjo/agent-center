import { z } from 'zod'

import { type Route, nextRoute } from '../../../routeContext/routeContext'
import {
  listFeatureAgents,
  renameFeatureAgent,
  setActiveFeatureAgent,
} from '../../../../../core/agents/featureAgents/featureAgents'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { sendJson, readBody } from '../../../http/http'
import {
  invalidOnFailure,
  parseOrInvalid,
} from '../../../invalidArguments/invalidArguments'
import {
  sendChatAgentMessage,
  setChatAgentEffort,
  setChatAgentModel,
  updateChatAgentInbox,
} from './utils/chatAgentActions/chatAgentActions'

export const chatAgentRoutes: Route[] = [
  {
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)(\/conversation|\/messages|\/model|\/active|\/inbox|\/effort)?$/,
    handle: async (route) => {
      const { request, response, options, previews, runner, match } = route
      const [, featureId, agentId, action] = match
      const root = options.root
      const knownAgents = await listFeatureAgents({ root, featureId })
      const known = knownAgents.agents.find((agent) => agent.id === agentId)
      if (!known)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'The selected agent no longer exists.',
        })
      const send = (body: unknown) => sendJson({ response, status: 200, body })
      const scope = { route, featureId, agentId }
      if ((!action || action === '/conversation') && request.method === 'GET')
        return send(await runner.inspectFeature({ featureId, agentId }))
      if (!action && request.method === 'POST') {
        const { name } = parseOrInvalid({
          schema: z.object({ name: z.string().trim().min(1).max(80) }).strict(),
          body: await readBody({ request }),
          message: 'Provide a valid agent name.',
        })
        return send(
          await invalidOnFailure('Could not rename the agent.', () =>
            renameFeatureAgent({ root, featureId, agentId, name }),
          ),
        )
      }
      if (!action && request.method === 'DELETE') {
        const result = await invalidOnFailure('Could not delete the agent.', async () => {
          const deleted = await runner.deleteAgent({ featureId, agentId })
          previews.stop({ key: `feature:${featureId}:${agentId}` })
          return deleted
        })
        return send(result)
      }
      if (action === '/active' && request.method === 'POST')
        return send(
          await invalidOnFailure('Could not switch agents.', () =>
            setActiveFeatureAgent({ root, featureId, agentId }),
          ),
        )
      if (action === '/effort' && request.method === 'POST')
        return send(await setChatAgentEffort({ ...scope, modelId: known.modelId }))
      if (action === '/inbox' && request.method === 'POST')
        return send(await updateChatAgentInbox(scope))
      if (action === '/model' && request.method === 'POST')
        return send(await setChatAgentModel(scope))
      if (action === '/messages' && request.method === 'POST')
        return send(await sendChatAgentMessage(scope))
      // No action here answers this method: a later route may.
      return nextRoute
    },
  },
]
