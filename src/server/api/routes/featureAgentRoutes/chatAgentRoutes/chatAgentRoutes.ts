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
import { z } from 'zod'
import { resolveAgentModelConfig } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import { setFeatureAgentEffort } from '../../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import {
  markFeatureAgentRead,
  markFeatureAgentUnread,
  setFeatureAgentPinned,
  setFeatureAgentArchived,
} from '../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { maxAttachmentRequestBytes } from '../../../../../modules/conversations/core/chatAttachments/chatAttachments'

export const chatAgentRoutes: Route[] = [
  {
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)(\/conversation|\/messages|\/model|\/active|\/inbox|\/effort)?$/,
    handle: async ({
      request,
      response,
      options,
      previews,
      runner,
      match: featureAgentRoute,
    }) => {
      const [, featureId, agentId, action] = featureAgentRoute
      const knownAgents = await listFeatureAgents({ root: options.root, featureId })
      if (!knownAgents.agents.some((agent) => agent.id === agentId))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'The selected agent no longer exists.',
        })
      if (!action && request.method === 'GET') {
        sendJson({
          response,
          status: 200,
          body: await runner.inspectFeature({ featureId, agentId }),
        })
        return
      }
      if (action === '/conversation' && request.method === 'GET') {
        sendJson({
          response,
          status: 200,
          body: await runner.inspectFeature({ featureId, agentId }),
        })
        return
      }
      if (!action && request.method === 'POST') {
        const parsed = z
          .object({ name: z.string().trim().min(1).max(80) })
          .strict()
          .safeParse(await readBody({ request }))
        if (!parsed.success)
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Provide a valid agent name.',
          })
        try {
          sendJson({
            response,
            status: 200,
            body: await renameFeatureAgent({
              root: options.root,
              featureId,
              agentId,
              name: parsed.data.name,
            }),
          })
        } catch (error) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message:
              error instanceof Error ? error.message : 'Could not rename the agent.',
          })
        }
        return
      }
      if (!action && request.method === 'DELETE') {
        try {
          const result = await runner.deleteAgent({ featureId, agentId })
          previews.stop({ key: `feature:${featureId}:${agentId}` })
          sendJson({ response, status: 200, body: result })
        } catch (error) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message:
              error instanceof Error ? error.message : 'Could not delete the agent.',
          })
        }
        return
      }
      if (action === '/active' && request.method === 'POST') {
        try {
          sendJson({
            response,
            status: 200,
            body: await setActiveFeatureAgent({
              root: options.root,
              featureId,
              agentId,
            }),
          })
        } catch (error) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: error instanceof Error ? error.message : 'Could not switch agents.',
          })
        }
        return
      }
      if (action === '/effort' && request.method === 'POST') {
        const parsed = z
          .object({ effort: z.string().trim().min(1).max(40) })
          .strict()
          .safeParse(await readBody({ request }))
        if (!parsed.success)
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Choose an effort level for this model.',
          })
        const known = knownAgents.agents.find((agent) => agent.id === agentId)
        if (known) {
          const model = await resolveAgentModelConfig({
            root: options.root,
            id: known.modelId,
          })
          const efforts = model.efforts?.length
            ? model.efforts
            : ['low', 'medium', 'high']
          if (!efforts.includes(parsed.data.effort))
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: `${model.label} supports ${efforts.join(', ')} effort.`,
            })
        }
        try {
          sendJson({
            response,
            status: 200,
            body: await setFeatureAgentEffort({
              root: options.root,
              featureId,
              agentId,
              effort: parsed.data.effort,
            }),
          })
        } catch (error) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message:
              error instanceof Error
                ? error.message
                : 'Could not change the effort level.',
          })
        }
        return
      }
      if (action === '/inbox' && request.method === 'POST') {
        const parsed = z
          .object({
            action: z.enum(['read', 'unread', 'pin', 'unpin', 'archive', 'unarchive']),
          })
          .strict()
          .safeParse(await readBody({ request }))
        if (!parsed.success)
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Provide a valid inbox action.',
          })
        try {
          if (parsed.data.action === 'read')
            await markFeatureAgentRead({ root: options.root, featureId, agentId })
          else if (parsed.data.action === 'unread')
            await markFeatureAgentUnread({ root: options.root, featureId, agentId })
          else if (parsed.data.action === 'pin' || parsed.data.action === 'unpin')
            await setFeatureAgentPinned({
              root: options.root,
              featureId,
              agentId,
              pinned: parsed.data.action === 'pin',
            })
          else
            await setFeatureAgentArchived({
              root: options.root,
              featureId,
              agentId,
              archived: parsed.data.action === 'archive',
            })
          sendJson({
            response,
            status: 200,
            body: await listFeatureAgents({ root: options.root, featureId }),
          })
        } catch (error) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message:
              error instanceof Error
                ? error.message
                : 'Could not update the agent inbox.',
          })
        }
        return
      }
      if (action === '/model' && request.method === 'POST') {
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
            body: await runner.setModel({ featureId, agentId, modelId: model.id }),
          })
        } catch (error) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message:
              error instanceof Error ? error.message : 'Could not change the model.',
          })
        }
        return
      }
      if (action === '/messages' && request.method === 'POST') {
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
        sendJson({
          response,
          status: 200,
          body: await runner.sendFeature({
            featureId,
            agentId,
            message: parsed.data.message,
            attachments: parsed.data.attachments,
            model: model?.id,
          }),
        })
        return
      }
      // No action here answers this method: a later route may.
      return nextRoute
    },
  },
]
