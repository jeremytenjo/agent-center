import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { listAgentTypeStartDefaults } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import {
  describeAgentType,
  listAgentTypes,
} from '../../../../core/agents/agentTypes/agentTypes'
import {
  createAgentType,
  deleteAgentType,
  setAgentTypeArchived,
  updateAgentType,
} from '../../../../core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import { FEATURE_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { conversationInstructions } from '../../../agents/conversationInstructions/conversationInstructions'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

const archiveAgentTypeBodySchema = z.object({ archived: z.boolean() }).strict()

export const agentTypeRoutes: Route[] = [
  {
    method: 'POST',
    path: /^\/api\/agent-types\/([a-z0-9-]+)\/archive$/,
    handle: async ({
      request,
      response,
      typeLayer,
      options,
      match: agentTypeArchive,
    }) => {
      const parsed = archiveAgentTypeBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide whether to archive the agent type.',
        })
      sendJson({
        response,
        status: 200,
        body: await setAgentTypeArchived({
          root: options.root,
          layer: typeLayer,
          id: agentTypeArchive[1],
          archived: parsed.data.archived,
        }),
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/agent-types\/([a-z0-9-]+)$/,
    handle: async ({
      response,
      modelRoot,
      typeLayer,
      options,
      match: agentTypeRoute,
    }) => {
      const described = await describeAgentType({
        root: options.root,
        layer: typeLayer,
        id: agentTypeRoute[1],
      })
      const { startDefaults } = await listAgentTypeStartDefaults({
        root: modelRoot,
        types: [described.type],
      })
      sendJson({
        response,
        status: 200,
        body: {
          ...described,
          startDefault: startDefaults[described.type.id],
          // Feature agents run the generated feature briefing instead.
          instructions:
            described.type.id === FEATURE_AGENT_TYPE_ID
              ? undefined
              : await conversationInstructions({
                  root: options.root,
                  typeId: described.type.id,
                  typeName: described.type.name,
                  systemPrompt: described.type.systemPrompt,
                }),
        },
      })
    },
  },
  {
    method: 'PATCH',
    path: /^\/api\/agent-types\/([a-z0-9-]+)$/,
    handle: async ({ request, response, typeLayer, options, match: agentTypeRoute }) => {
      sendJson({
        response,
        status: 200,
        body: await updateAgentType({
          root: options.root,
          layer: typeLayer,
          id: agentTypeRoute[1],
          input: await readBody({ request }),
        }),
      })
    },
  },
  {
    method: 'DELETE',
    path: /^\/api\/agent-types\/([a-z0-9-]+)$/,
    handle: async ({ response, typeLayer, options, match: agentTypeRoute }) => {
      sendJson({
        response,
        status: 200,
        body: await deleteAgentType({
          root: options.root,
          layer: typeLayer,
          id: agentTypeRoute[1],
        }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/agent-types',
    handle: async ({ response, url, modelRoot, typeLayer, options }) => {
      const includeArchived = ['1', 'true'].includes(
        url.searchParams.get('includeArchived') ?? '',
      )
      const listed = await listAgentTypes({
        root: options.root,
        layer: typeLayer,
        includeArchived,
      })
      const { startDefaults } = await listAgentTypeStartDefaults({
        root: modelRoot,
        types: listed.types,
      })
      sendJson({ response, status: 200, body: { ...listed, startDefaults } })
    },
  },
  {
    method: 'POST',
    path: '/api/agent-types',
    handle: async ({ request, response, typeLayer, options }) => {
      sendJson({
        response,
        status: 201,
        body: await createAgentType({
          root: options.root,
          layer: typeLayer,
          input: await readBody({ request }),
        }),
      })
    },
  },
]
