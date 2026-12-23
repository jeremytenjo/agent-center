import type { Route } from '../../../routeContext/routeContext'
import { modelOrderRoute } from '../modelOrderRoute'
import { sendJson, readBody } from '../../../http/http'
import {
  listAgentModelSettings,
  connectAntigravityProvider,
  connectClaudeProvider,
  createAgentModel,
  importProviderModel,
  syncAgentModelEfforts,
} from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { z } from 'zod'
import {
  readClaudeAuthStatus,
  resolveClaudeConfigDir,
} from '../../../../../core/agents/claudeAccounts/claudeAccounts'
import { readProviderUsage } from '../../../../../core/agents/providerUsage/providerUsage'
import {
  listAvailableProviderModels,
  discoverProviderModels,
} from '../../../../../core/agents/agentModelSettings/discoverModels'
import {
  agentModelProviderSchema,
  agentModelRuntimeSchema,
  agentModelAuthSchema,
} from '../../../../../schemas/agentModel.schema'

export const agentModelCatalogRoutes: Route[] = [
  modelOrderRoute,
  {
    method: 'GET',
    path: '/api/agent-models',
    handle: async ({ response, modelRoot }) => {
      sendJson({
        response,
        status: 200,
        body: await listAgentModelSettings({ root: modelRoot }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/connect-antigravity',
    handle: async ({ response, modelRoot }) => {
      try {
        sendJson({
          response,
          status: 200,
          body: await connectAntigravityProvider({ root: modelRoot }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not connect Antigravity.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/connect-claude',
    handle: async ({ request, response, modelRoot, accountRoot }) => {
      const parsed = z
        .object({ account: z.enum(['machine', 'project']) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose which Claude account to use.',
        })
      const status = await readClaudeAuthStatus({
        configDir: await resolveClaudeConfigDir({
          root: accountRoot(),
          account: parsed.data.account,
        }),
        fresh: true,
      })
      if (!status.signedIn)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Sign in to Claude before connecting it.',
        })
      sendJson({
        response,
        status: 200,
        body: await connectClaudeProvider({
          root: modelRoot,
          account: parsed.data.account,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models',
    handle: async ({ request, response, modelRoot }) => {
      try {
        sendJson({
          response,
          status: 201,
          body: await createAgentModel({
            root: modelRoot,
            input: await readBody({ request }),
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not create the model.',
        })
      }
    },
  },
  {
    method: 'GET',
    path: '/api/agent-models/usage',
    handle: async ({ response, url, modelRoot }) => {
      const modelId = url.searchParams.get('modelId') ?? ''
      sendJson({
        response,
        status: 200,
        body: await readProviderUsage({ root: modelRoot, modelId }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/agent-models/available',
    handle: async ({ response, modelRoot }) => {
      sendJson({
        response,
        status: 200,
        body: await listAvailableProviderModels({ root: modelRoot }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/import',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({
          providerName: z.string().trim().min(1).max(40),
          modelId: z.string().trim().min(1).max(100),
          label: z.string().trim().min(1).max(80),
          description: z.string().trim().max(200).optional(),
          efforts: z.array(z.string().trim().min(1).max(40)).min(1).max(10).optional(),
          defaultEffort: z.string().trim().min(1).max(40).optional(),
          makeDefault: z.boolean().optional(),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide a provider and model to add.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await importProviderModel({ root: modelRoot, ...parsed.data }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not add the provider model.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/discover',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({
          provider: agentModelProviderSchema,
          runtime: agentModelRuntimeSchema,
          command: z.string().trim().max(500).optional(),
          auth: agentModelAuthSchema,
          apiKey: z.string().max(500).optional(),
          modelId: z.string().trim().max(64).optional(),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide a provider, runtime, and authentication to load models.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: {
            models: await discoverProviderModels({
              root: modelRoot,
              ...parsed.data,
            }),
          },
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not load provider models.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/sync-efforts',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({
          models: z
            .array(
              z
                .object({
                  id: z.string().min(1).max(64),
                  efforts: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
                  defaultEffort: z.string().trim().min(1).max(40).optional(),
                })
                .strict(),
            )
            .min(1)
            .max(100),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide valid model effort metadata.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await syncAgentModelEfforts({
            root: modelRoot,
            models: parsed.data.models,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not sync the model efforts.',
        })
      }
    },
  },
]
