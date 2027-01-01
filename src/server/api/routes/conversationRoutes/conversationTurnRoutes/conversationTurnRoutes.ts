import type { Route } from '../../../routeContext/routeContext'
import { assertPersonAnswersHandoffRun } from '../../../../../modules/handoffs/server/handoffRunGuard/handoffRunGuard'
import { z } from 'zod'
import { readBody, sendJson } from '../../../http/http'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import {
  agentConversationCtaSchema,
  questionAnswerRecordSchema,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
} from '../../../../../schemas/agentType.schema'
import {
  getAgentConversation,
  updateAgentConversationInbox,
  updateAgentConversation,
} from '../../../../../core/agents/agentConversations/agentConversations'
import {
  updateAgentConversationMessageCtas,
  appendAgentConversationMessages,
} from '../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { announceMessageQueueChange } from '../../messageQueueRoutes/messageQueueRoutes'
import { agentModelRuntimeError } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import {
  agentConversationMessageBodySchema,
  updateAgentConversationModelBodySchema,
  resolveEnabledAgentModel,
  assertSupportedEffort,
} from '../conversationRequestSchemas/conversationRequestSchemas'

export const conversationTurnRoutes: Route[] = [
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/questions\/([A-Za-z0-9-]+)$/,
    handle: async ({
      request,
      response,
      conversationRunner,
      options,
      publishingHostToken,
      match: generalQuestion,
    }) => {
      await assertPersonAnswersHandoffRun({
        root: options.root,
        conversationId: generalQuestion[1],
        request,
        hostToken: publishingHostToken,
      })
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
      await conversationRunner.answerQuestion({
        conversationId: generalQuestion[1],
        questionId: generalQuestion[2],
        answer: parsed.data.cancelled
          ? { cancelled: true }
          : { answers: parsed.data.answers },
      })
      sendJson({ response, status: 200, body: { ok: true } })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/approvals\/([^/]+)$/,
    handle: async ({
      request,
      response,
      conversationRunner,
      options,
      publishingHostToken,
      match: generalApproval,
    }) => {
      await assertPersonAnswersHandoffRun({
        root: options.root,
        conversationId: generalApproval[1],
        request,
        hostToken: publishingHostToken,
      })
      const parsed = z
        .object({ decision: z.enum(['accept', 'acceptForSession', 'decline']) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose allow, always allow, or deny.',
        })
      await conversationRunner.respondToApproval({
        conversationId: generalApproval[1],
        approvalId: decodeURIComponent(generalApproval[2]),
        decision: parsed.data.decision,
      })
      sendJson({ response, status: 200, body: { ok: true } })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/continue$/,
    handle: async ({
      response,
      conversationRunner,
      match: agentConversationContinue,
    }) => {
      sendJson({
        response,
        status: 200,
        body: await conversationRunner.continueQueued({
          conversationId: agentConversationContinue[1],
        }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/stop$/,
    handle: async ({ response, conversationRunner, match: agentConversationStop }) => {
      sendJson({
        response,
        status: 200,
        body: await conversationRunner.stop({
          conversationId: agentConversationStop[1],
        }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/messages$/,
    handle: async ({
      request,
      response,
      broadcast,
      conversationRunner,
      match: agentConversationMessages,
    }) => {
      const parsed = agentConversationMessageBodySchema.safeParse(
        await readBody({ request, maxBytes: Number.POSITIVE_INFINITY }),
      )
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Write a message before sending.',
        })
      const turn = {
        conversationId: agentConversationMessages[1],
        message: parsed.data.message,
        attachments: parsed.data.attachments,
      }
      const result = parsed.data.queueIfBusy
        ? await conversationRunner.sendOrQueue(turn)
        : await conversationRunner.send(turn)
      if ('queued' in result && result.queued) announceMessageQueueChange({ broadcast })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/setup-messages$/,
    handle: async ({
      request,
      response,
      options,
      match: agentConversationSetupMessages,
    }) => {
      const parsed = z
        .object({
          messages: z
            .array(
              z.union([
                z.string().trim().min(1).max(4_000),
                z
                  .object({
                    text: z.string().trim().min(1).max(4_000),
                    ctas: z.array(agentConversationCtaSchema).max(4).optional(),
                    // A setup step the human answered, shown as its "Answered" line.
                    answers: z.array(questionAnswerRecordSchema).max(10).optional(),
                  })
                  .strict(),
              ]),
            )
            .min(1)
            .max(20),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide the setup messages to record.',
        })
      const conversation = await getAgentConversation({
        root: options.root,
        id: agentConversationSetupMessages[1],
      })
      const setupConversation =
        conversation.title === 'Project setup' &&
        (conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID ||
          conversation.typeId === 'task')
      if (!setupConversation)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Setup messages belong to the Project setup conversation.',
        })
      const existingByText = new Map(
        conversation.messages.map((message) => [message.text, message]),
      )
      const added: {
        text: string
        ctas?: z.infer<typeof agentConversationCtaSchema>[]
        answers?: z.infer<typeof questionAnswerRecordSchema>[]
      }[] = []
      for (const message of parsed.data.messages) {
        const incoming = typeof message === 'string' ? { text: message } : message
        const existing = existingByText.get(incoming.text)
        if (!existing) {
          added.push(incoming)
          continue
        }
        // Older conversations already contain the text; keep its message
        // but add the actions the newer setup flow gives it.
        if (
          incoming.ctas?.length &&
          JSON.stringify(existing.ctas ?? []) !== JSON.stringify(incoming.ctas)
        )
          await updateAgentConversationMessageCtas({
            root: options.root,
            id: conversation.id,
            messageId: existing.id,
            ctas: incoming.ctas,
          })
      }
      if (added.length > 0) {
        await appendAgentConversationMessages({
          root: options.root,
          id: conversation.id,
          messages: added.map((message) => ({
            role: 'agent',
            text: message.text,
            ...(message.ctas?.length ? { ctas: message.ctas } : {}),
            ...(message.answers?.length ? { answers: message.answers } : {}),
          })),
        })
        await updateAgentConversationInbox({
          root: options.root,
          id: conversation.id,
          action: 'read',
        })
      }
      sendJson({
        response,
        status: 200,
        body: {
          conversation: await getAgentConversation({
            root: options.root,
            id: conversation.id,
          }),
        },
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/model$/,
    handle: async ({ request, response, options, match: agentConversationModel }) => {
      const parsed = updateAgentConversationModelBodySchema.safeParse(
        await readBody({ request }),
      )
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a model or effort to change.',
        })
      const conversation = await getAgentConversation({
        root: options.root,
        id: agentConversationModel[1],
      })
      const model = await resolveEnabledAgentModel({
        root: options.root,
        modelId: parsed.data.modelId ?? conversation.modelId,
      })
      const effort = parsed.data.effort ?? conversation.effort
      assertSupportedEffort({ model, effort })
      const readiness = agentModelRuntimeError({ model })
      if (readiness)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: readiness,
        })
      const updated = await updateAgentConversation({
        root: options.root,
        id: conversation.id,
        input: { modelId: model.id, effort },
      })
      sendJson({ response, status: 200, body: { conversation: updated } })
    },
  },
]
