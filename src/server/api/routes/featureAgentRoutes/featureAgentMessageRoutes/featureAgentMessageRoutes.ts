import type { Route } from '../../../routeContext/routeContext'
import { sendJson, readBody } from '../../../http/http'
import { z } from 'zod'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { resolveAgentModelConfig } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import { maxAttachmentRequestBytes } from '../../../../../modules/conversations/core/chatAttachments/chatAttachments'

export const featureAgentMessageRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/agent(\/messages)?$/,
    when: ({ match: featureAgent }) => !featureAgent[2],
    handle: async ({ response, runner, match: featureAgent }) => {
      sendJson({
        response,
        status: 200,
        body: await runner.inspectFeature({ featureId: featureAgent[1] }),
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/agents\/([a-f0-9-]{36})(\/messages)?$/,
    when: ({ match: agentRun }) => !agentRun[3],
    handle: async ({ response, runner, match: agentRun }) => {
      const result = await runner.inspect({
        featureId: agentRun[1],
        runId: agentRun[2],
      })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/agent\/model$/,
    handle: async ({ request, response, options, runner, match: agentModel }) => {
      const parsed = z
        .object({ model: z.string().min(1).max(80) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an enabled model from Agent Center settings.',
        })
      const model = await resolveAgentModelConfig({
        root: options.root,
        id: parsed.data.model,
      }).catch(() => undefined)
      if (!model || model.id !== parsed.data.model)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an enabled model from Agent Center settings.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await runner.setModel({
            featureId: agentModel[1],
            modelId: model.id,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not change the model.',
        })
      }
    },
  },
  {
    method: 'POST',
    // A message to the feature agent, or to one of its runs.
    path: /^\/api\/features\/[a-z0-9-]+\/(?:agent|agents\/[a-f0-9-]{36})\/messages$/,
    handle: async ({ request, response, url, options, runner }) => {
      const featureAgent = url.pathname.match(
        /^\/api\/features\/([a-z0-9-]+)\/agent(\/messages)?$/,
      )
      const agentRun = url.pathname.match(
        /^\/api\/features\/([a-z0-9-]+)\/agents\/([a-f0-9-]{36})(\/messages)?$/,
      )
      const parsed = z
        .object({
          message: z.string().trim().max(12000),
          attachments: z
            .array(
              z
                .object({
                  name: z.string().min(1).max(255),
                  data: z.string(),
                })
                .strict(),
            )
            .optional(),
          model: z.string().min(1).max(80).optional(),
        })
        .strict()
        .safeParse(await readBody({ request, maxBytes: maxAttachmentRequestBytes }))
      if (!parsed.success || (!parsed.data.message && !parsed.data.attachments?.length))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide a message or attachments within the size limit.',
        })
      const model = parsed.data.model
        ? await resolveAgentModelConfig({
            root: options.root,
            id: parsed.data.model,
          }).catch(() => undefined)
        : undefined
      if (parsed.data.model && (!model || model.id !== parsed.data.model))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an enabled model from Agent Center settings.',
        })
      const result = featureAgent
        ? await runner.sendFeature({
            featureId: featureAgent[1],
            message: parsed.data.message,
            attachments: parsed.data.attachments,
            model: model?.id,
          })
        : await runner.send({
            featureId: agentRun![1],
            runId: agentRun![2],
            message: parsed.data.message,
            attachments: parsed.data.attachments,
          })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/stop$/,
    handle: async ({ response, runner, match: stopAgentRoute }) => {
      try {
        await runner.stopAgent({
          featureId: stopAgentRoute[1],
          agentId: stopAgentRoute[2],
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not stop the agent.',
        })
      }
      sendJson({
        response,
        status: 200,
        body: await runner.inspectFeature({
          featureId: stopAgentRoute[1],
          agentId: stopAgentRoute[2],
        }),
      })
    },
  },
]
