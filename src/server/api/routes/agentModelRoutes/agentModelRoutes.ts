import { z } from 'zod'
import {
  agentModelAuthSchema,
  agentModelProviderSchema,
  agentModelRuntimeSchema,
} from '../../../../schemas/agentModel.schema'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  applyDefaultModelEverywhere,
  connectClaudeProvider,
  connectAntigravityProvider,
  clearAgentTypeDefault,
  createAgentModel,
  deleteAgentModel,
  deleteAgentProvider,
  importProviderModel,
  listAgentModelSettings,
  setAgentModelDefaultEffort,
  setAgentTypeDefault,
  setCommitMessageEffort,
  setCommitMessageModel,
  setDefaultAgentEffort,
  setDefaultAgentModel,
  setPlanningEffort,
  setPlanningModel,
  setProviderApiKey,
  setProviderDefaultAgentModel,
  syncAgentModelEfforts,
  updateAgentModel,
  updateProviderConnection,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { readProviderUsage } from '../../../../core/agents/providerUsage/providerUsage'
import { checkProviderApiKey } from '../../../../core/agents/providerKeyCheck/providerKeyCheck'
import {
  readClaudeAuthStatus,
  resolveClaudeConfigDir,
} from '../../../../core/agents/claudeAccounts/claudeAccounts'
import {
  discoverProviderModels,
  listAvailableProviderModels,
} from '../../../../core/agents/agentModelSettings/discoverModels'
import { listAgentTypes } from '../../../../core/agents/agentTypes/agentTypes'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'
import { modelOrderRoute } from './modelOrderRoute'

export const agentModelRoutes: Route[] = [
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
  {
    method: 'POST',
    path: '/api/agent-models/apply-default',
    handle: async ({ response, globalScope, modelRoot, options }) => {
      const { types } = await listAgentTypes({ root: options.root })
      try {
        sendJson({
          response,
          status: 200,
          body: await applyDefaultModelEverywhere({
            root: modelRoot,
            // Custom types belong to one project, so Agent Center sets built-in ones.
            typeIds: types
              .filter((type) => !type.archivedAt && (!globalScope || type.builtIn))
              .map((type) => type.id),
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not apply the project default.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/type-default',
    handle: async ({ request, response, modelRoot, options }) => {
      const parsed = z
        .object({
          typeId: z.string().trim().min(1).max(64),
          modelId: z.string().trim().min(1).max(64).optional(),
          effort: z.string().trim().min(1).max(40).optional(),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an agent type and a model for it.',
        })
      const { types } = await listAgentTypes({ root: options.root })
      if (!types.some((type) => type.id === parsed.data.typeId))
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: 'That agent type no longer exists.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setAgentTypeDefault({
            root: modelRoot,
            typeId: parsed.data.typeId,
            ...(parsed.data.modelId ? { modelId: parsed.data.modelId } : {}),
            ...(parsed.data.effort ? { effort: parsed.data.effort } : {}),
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the agent type default.',
        })
      }
    },
  },
  {
    method: 'DELETE',
    path: '/api/agent-models/type-default',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ typeId: z.string().trim().min(1).max(64) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an agent type.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await clearAgentTypeDefault({
            root: modelRoot,
            typeId: parsed.data.typeId,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not clear the agent type default.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/commit-message-model',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ id: z.string().trim().min(1).max(64) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an enabled commit message model.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setCommitMessageModel({ root: modelRoot, id: parsed.data.id }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the commit message model.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/commit-message-effort',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ effort: z.string().trim().min(1).max(40) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a supported commit message effort.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setCommitMessageEffort({
            root: modelRoot,
            effort: parsed.data.effort,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the commit message effort.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/planning-model',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ id: z.string().trim().min(1).max(64) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an enabled model for feature planning.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setPlanningModel({ root: modelRoot, id: parsed.data.id }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the create feature model.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/planning-effort',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ effort: z.string().trim().min(1).max(40) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a supported create feature effort.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setPlanningEffort({
            root: modelRoot,
            effort: parsed.data.effort,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the create feature effort.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/default-effort',
    handle: async ({ request, response, modelRoot }) => {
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
          body: await setDefaultAgentEffort({
            root: modelRoot,
            effort: parsed.data.effort,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not set the default effort.',
        })
      }
    },
  },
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
