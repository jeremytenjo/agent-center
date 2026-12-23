import type { Route } from '../../../routeContext/routeContext'
import { z } from 'zod'
import { readBody, sendJson } from '../../../http/http'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import {
  setAgentModelDefaultEffort,
  setProviderDefaultAgentModel,
  setDefaultAgentModel,
  updateAgentModel,
  deleteAgentModel,
} from '../../../../../core/agents/agentModelSettings/agentModelSettings'

export const agentModelEntryRoutes: Route[] = [
  {
    method: 'POST',
    path: /^\/api\/agent-models\/([a-z0-9.-]+)(\/default|\/provider-default|\/effort)?$/,
    when: ({ match: agentModelSettings }) => agentModelSettings[2] === '/effort',
    handle: async ({ request, response, modelRoot, match: agentModelSettings }) => {
      const parsed = z
        .object({ effort: z.string().trim().min(1).max(40) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a supported effort level.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setAgentModelDefaultEffort({
            root: modelRoot,
            id: agentModelSettings[1],
            effort: parsed.data.effort,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the model default effort.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-models\/([a-z0-9.-]+)(\/default|\/provider-default|\/effort)?$/,
    when: ({ match: agentModelSettings }) =>
      agentModelSettings[2] === '/provider-default',
    handle: async ({ response, modelRoot, match: agentModelSettings }) => {
      try {
        sendJson({
          response,
          status: 200,
          body: await setProviderDefaultAgentModel({
            root: modelRoot,
            id: agentModelSettings[1],
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the provider default model.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-models\/([a-z0-9.-]+)(\/default|\/provider-default|\/effort)?$/,
    when: ({ match: agentModelSettings }) => agentModelSettings[2] === '/default',
    handle: async ({ response, modelRoot, match: agentModelSettings }) => {
      try {
        sendJson({
          response,
          status: 200,
          body: await setDefaultAgentModel({
            root: modelRoot,
            id: agentModelSettings[1],
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not set the default model.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-models\/([a-z0-9.-]+)(\/default|\/provider-default|\/effort)?$/,
    handle: async ({ request, response, modelRoot, match: agentModelSettings }) => {
      try {
        sendJson({
          response,
          status: 200,
          body: await updateAgentModel({
            root: modelRoot,
            id: agentModelSettings[1],
            input: await readBody({ request }),
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not update the model.',
        })
      }
    },
  },
  {
    method: 'DELETE',
    path: /^\/api\/agent-models\/([a-z0-9.-]+)(\/default|\/provider-default|\/effort)?$/,
    handle: async ({ response, modelRoot, match: agentModelSettings }) => {
      try {
        sendJson({
          response,
          status: 200,
          body: await deleteAgentModel({
            root: modelRoot,
            id: agentModelSettings[1],
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not delete the model.',
        })
      }
    },
  },
]
