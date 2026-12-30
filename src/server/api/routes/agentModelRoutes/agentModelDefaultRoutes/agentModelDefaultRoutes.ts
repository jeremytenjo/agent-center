import type { Route } from '../../../routeContext/routeContext'
import { listAgentTypes } from '../../../../../core/agents/agentTypes/agentTypes'
import { sendJson, readBody } from '../../../http/http'
import {
  applyDefaultModelEverywhere,
  setAgentTypeDefault,
  clearAgentTypeDefault,
  setCommitMessageModel,
  setCommitMessageEffort,
  setGuideModel,
  setGuideEffort,
  setPlanningModel,
  setPlanningEffort,
  setDefaultAgentEffort,
} from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { z } from 'zod'
import { setAgentTypeFallbacks } from '../../../../../core/agents/agentModelSettings/agentModelDefaults/agentModelDefaults'
import { agentModelTypeFallbacksSchema } from '../../../../../schemas/agentModel.schema'

export const agentModelDefaultRoutes: Route[] = [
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
    method: 'POST',
    path: '/api/agent-models/type-fallbacks',
    handle: async ({ request, response, modelRoot, options }) => {
      const parsed = z
        .object({
          typeId: z.string().trim().min(1).max(64),
          fallbacks: agentModelTypeFallbacksSchema,
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an agent type and up to eight fallback models.',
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
          body: await setAgentTypeFallbacks({ root: modelRoot, ...parsed.data }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not save the fallback models.',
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
    path: '/api/agent-models/guide-model',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ id: z.string().trim().min(1).max(64) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an enabled model to answer Agent Center questions.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setGuideModel({ root: modelRoot, id: parsed.data.id }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the Ask Agent Center model.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/agent-models/guide-effort',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ effort: z.string().trim().min(1).max(40) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a supported Ask Agent Center effort.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await setGuideEffort({ root: modelRoot, effort: parsed.data.effort }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not set the Ask Agent Center effort.',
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
]
