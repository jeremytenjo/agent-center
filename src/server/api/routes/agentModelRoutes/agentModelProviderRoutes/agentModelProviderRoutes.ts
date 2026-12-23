import type { Route } from '../../../routeContext/routeContext'
import { z } from 'zod'
import {
  agentModelRuntimeSchema,
  agentModelAuthSchema,
} from '../../../../../schemas/agentModel.schema'
import { readBody, sendJson } from '../../../http/http'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import {
  updateProviderConnection,
  deleteAgentProvider,
  setProviderApiKey,
} from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import { checkProviderApiKey } from '../../../../../core/agents/providerKeyCheck/providerKeyCheck'

export const agentModelProviderRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/agent-models/provider-connection',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({
          providerName: z.string().trim().min(1).max(40),
          runtime: agentModelRuntimeSchema,
          auth: agentModelAuthSchema,
          command: z.string().trim().min(1).max(500).nullable(),
          apiKey: z.string().max(500).optional(),
          clearApiKey: z.boolean().optional(),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Invalid provider connection settings.',
        })
      sendJson({
        response,
        status: 200,
        body: await updateProviderConnection({ root: modelRoot, ...parsed.data }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/provider-remove',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ providerName: z.string().trim().min(1).max(40) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a provider to remove.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await deleteAgentProvider({
            root: modelRoot,
            providerName: parsed.data.providerName,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not remove the provider.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/provider-key',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({
          providerName: z.string().trim().min(1).max(40),
          apiKey: z.string().trim().min(1).max(500),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Enter an API key for this provider.',
        })
      try {
        // Refuse a key the provider rejects here, not on the first message.
        await checkProviderApiKey({ root: modelRoot, ...parsed.data })
        sendJson({
          response,
          status: 200,
          body: await setProviderApiKey({ root: modelRoot, ...parsed.data }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not save the API key.',
        })
      }
    },
  },
]
