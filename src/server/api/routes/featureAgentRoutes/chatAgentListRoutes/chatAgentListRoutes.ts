import type { Route } from '../../../routeContext/routeContext'
import { sendJson, readBody } from '../../../http/http'
import {
  listFeatureAgents,
  createFeatureAgent,
} from '../../../../../core/agents/featureAgents/featureAgents'
import { z } from 'zod'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { resolveAgentModelConfig } from '../../../../../core/agents/agentModelSettings/agentModelSettings'

export const chatAgentListRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents$/,
    handle: async ({ response, options, match: featureAgentList }) => {
      sendJson({
        response,
        status: 200,
        body: await listFeatureAgents({
          root: options.root,
          featureId: featureAgentList[1],
        }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents$/,
    handle: async ({ request, response, options, match: featureAgentList }) => {
      const parsed = z
        .object({
          name: z.string().trim().min(1).max(80).optional(),
          goal: z.string().trim().min(1).max(500).optional(),
          modelId: z.string().min(1).max(80).optional(),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide a valid agent name or model.',
        })
      if (parsed.data.modelId) {
        const model = await resolveAgentModelConfig({
          root: options.root,
          id: parsed.data.modelId,
        }).catch(() => undefined)
        if (!model || model.id !== parsed.data.modelId)
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Choose an enabled model from Agent Center settings.',
          })
      }
      try {
        sendJson({
          response,
          status: 201,
          body: await createFeatureAgent({
            root: options.root,
            featureId: featureAgentList[1],
            input: parsed.data,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not create the agent.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/questions\/([^/]+)$/,
    handle: async ({ request, response, runner, match: questionRoute }) => {
      const [, questionFeatureId, questionAgentId, questionId] = questionRoute
      const parsed = z
        .object({
          answers: z
            .array(
              z.object({
                id: z.string().min(1),
                selected: z.array(z.string()),
                custom: z.string().optional(),
              }),
            )
            .optional(),
          cancelled: z.boolean().optional(),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success || (!parsed.data.answers && !parsed.data.cancelled))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Answer the question or skip it.',
        })
      try {
        await runner.answerQuestion({
          featureId: questionFeatureId,
          agentId: questionAgentId,
          questionId: decodeURIComponent(questionId),
          answer: parsed.data.cancelled
            ? { cancelled: true }
            : { answers: parsed.data.answers },
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not answer the question.',
        })
      }
      sendJson({
        response,
        status: 200,
        body: await runner.inspectFeature({
          featureId: questionFeatureId,
          agentId: questionAgentId,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/approvals\/([^/]+)$/,
    handle: async ({ request, response, runner, match: approvalRoute }) => {
      const [, approvalFeatureId, approvalAgentId, approvalId] = approvalRoute
      const parsed = z
        .object({ decision: z.enum(['accept', 'acceptForSession', 'decline']) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose allow, always allow, or deny.',
        })
      try {
        await runner.respondToApproval({
          featureId: approvalFeatureId,
          agentId: approvalAgentId,
          approvalId: decodeURIComponent(approvalId),
          decision: parsed.data.decision,
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error ? error.message : 'Could not answer the approval.',
        })
      }
      sendJson({
        response,
        status: 200,
        body: await runner.inspectFeature({
          featureId: approvalFeatureId,
          agentId: approvalAgentId,
        }),
      })
    },
  },
]
