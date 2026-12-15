import { resolveAgentRuntimeRoot } from '../../../../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { z } from 'zod'
import {
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  agentConversationCtaSchema,
  agentConversationTitleSchema,
  questionAnswerRecordSchema,
} from '../../../../schemas/agentType.schema'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import {
  listComposerFiles,
  listComposerSkills,
} from '../../../../core/composer/composerItems'
import {
  agentModelRuntimeError,
  readAgentModelSettings,
  resolveAgentTypeModelDefault,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { ensureAgentWorktree } from '../../../../core/agents/agentWorktrees/agentWorktrees'
import { readFeatureAgents } from '../../../../core/agents/featureAgents/featureAgents'
import {
  appendAgentConversationMessages,
  createAgentConversation,
  getAgentConversation,
  listAgentConversations,
  updateAgentConversation,
  updateAgentConversationInbox,
  updateAgentConversationMessageCtas,
} from '../../../../core/agents/agentConversations/agentConversations'
import {
  getAgentType,
  isStartableAgentType,
} from '../../../../core/agents/agentTypes/agentTypes'
import { assertPersonAnswersHandoffRun } from '../../../../modules/handoffs/server'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'
import { conversationMediaFile } from './utils/conversationMediaFile/conversationMediaFile'

const agentTypeIdBodySchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64)

const createAgentConversationBodySchema = z
  .object({
    typeId: agentTypeIdBodySchema,
    title: z.string().trim().min(1).max(120).optional(),
    modelId: z.string().trim().min(1).max(80).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
  })
  .strict()

const updateAgentConversationModelBodySchema = z
  .object({
    modelId: z.string().trim().min(1).max(80).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
  })
  .strict()
  .refine((value) => value.modelId !== undefined || value.effort !== undefined, {
    message: 'Choose a model or effort.',
  })

const agentConversationMessageBodySchema = z
  .object({
    message: z.string().trim().max(12_000),
    attachments: z
      .array(
        z
          .object({ name: z.string().min(1).max(255), data: z.string().max(6_000_000) })
          .strict(),
      )
      .max(5)
      .optional(),
  })
  .strict()
  .refine((value) => Boolean(value.message || value.attachments?.length))

async function resolveEnabledAgentModel(props: { root: string; modelId: string }) {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.modelId && candidate.enabled,
  )
  if (!model) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `The model "${props.modelId}" is not enabled in Agent Center model settings.`,
    })
  }
  return model
}

function assertSupportedEffort(props: {
  model: Awaited<ReturnType<typeof resolveEnabledAgentModel>>
  effort: string
}): void {
  const efforts = props.model.efforts?.length
    ? props.model.efforts
    : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `This model supports ${efforts.join(', ')} effort.`,
    })
  }
}

export const conversationRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/attachments\/([a-f0-9-]+)$/,
    handle: async ({ response, url, options, match: conversationAttachment }) => {
      const conversation = await getAgentConversation({
        root: options.root,
        id: conversationAttachment[1],
      })
      const attachment = conversation.messages
        .flatMap((message) => message.attachments ?? [])
        .find((file) => file.id === conversationAttachment[2])
      if (!attachment)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Attachment not found.',
        })
      const path = join(
        options.root,
        '.agent-center',
        'conversation-attachments',
        conversation.id,
        attachment.id,
      )
      const info = await stat(path).catch(() => null)
      if (!info?.isFile())
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Attachment not found.',
        })
      const imageTypes: Record<string, string> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml',
        '.avif': 'image/avif',
        '.bmp': 'image/bmp',
      }
      const imageType =
        url.searchParams.get('preview') === '1'
          ? imageTypes[extname(attachment.name).toLowerCase()]
          : undefined
      response.writeHead(200, {
        'Content-Type': imageType ?? 'application/octet-stream',
        'Content-Disposition': `${imageType ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
      })
      createReadStream(path).pipe(response)
    },
  },
  {
    method: 'GET',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/files$/,
    handle: async ({ response, url, options, match: conversationFile }) => {
      const conversation = await getAgentConversation({
        root: options.root,
        id: conversationFile[1],
      })
      const { file } = await conversationMediaFile({
        root: options.root,
        conversationId: conversation.id,
        agentWorktree: conversation.agentWorktree,
        path: url.searchParams.get('path') ?? '',
      })
      if (!file)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Media file not found.',
        })
      response.writeHead(200, {
        'Content-Type': file.contentType,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
      })
      createReadStream(file.path).pipe(response)
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/title$/,
    handle: async ({
      request,
      response,
      conversationRunner,
      match: agentConversationTitle,
    }) => {
      const parsed = z
        .object({ title: agentConversationTitleSchema })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Enter a conversation name of up to 120 characters.',
        })
      sendJson({
        response,
        status: 200,
        body: await conversationRunner.rename({
          conversationId: agentConversationTitle[1],
          title: parsed.data.title,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/inbox$/,
    handle: async ({
      request,
      response,
      conversationRunner,
      match: agentConversationInbox,
    }) => {
      const parsed = z
        .object({
          action: z.enum(['read', 'unread', 'pin', 'unpin', 'archive', 'unarchive']),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose a supported conversation action.',
        })
      sendJson({
        response,
        status: 200,
        body: await conversationRunner.inbox({
          conversationId: agentConversationInbox[1],
          action: parsed.data.action,
        }),
      })
    },
  },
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
      conversationRunner,
      match: agentConversationMessages,
    }) => {
      const parsed = agentConversationMessageBodySchema.safeParse(
        await readBody({ request, maxBytes: 6_100_000 }),
      )
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Write a message before sending.',
        })
      sendJson({
        response,
        status: 200,
        body: await conversationRunner.send({
          conversationId: agentConversationMessages[1],
          message: parsed.data.message,
          attachments: parsed.data.attachments,
        }),
      })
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
  {
    method: 'GET',
    path: /^\/api\/previews\/(conversation|feature)\/([A-Za-z0-9-]+)(?:\/([A-Za-z0-9-]+))?$/,
    handle: async ({ response, previews, match: previewRoute }) => {
      const [, kind, first, second] = previewRoute
      sendJson({
        response,
        status: 200,
        body: await previews.status({ key: `${kind}:${first}:${second ?? ''}` }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/previews\/(conversation|feature)\/([A-Za-z0-9-]+)(?:\/([A-Za-z0-9-]+))?$/,
    handle: async ({ response, options, previews, match: previewRoute }) => {
      const [, kind, first, second] = previewRoute
      let workspace = options.root
      let label = 'Agent'
      if (kind === 'conversation' && !second) {
        const conversation = await getAgentConversation({
          root: options.root,
          id: first,
        })
        label = conversation.title ?? conversation.typeName
        if (conversation.agentWorktree !== false)
          workspace = (
            await ensureAgentWorktree({
              root: options.root,
              featureId: 'conversations',
              agentId: first,
            })
          ).path
      } else if (kind === 'feature' && second) {
        const bundle = await loadFeatureBundle({ root: options.root, featureId: first })
        const agent = readFeatureAgents({ state: bundle.state }).agents.find(
          (candidate) => candidate.id === second,
        )
        if (!agent) throw new Error('Agent not found.')
        label = agent.name
        workspace = (
          await resolveAgentRuntimeRoot({ root: options.root, featureId: first, agent })
        ).root
      } else throw new Error('Invalid preview identity.')
      const preview = await previews.start({
        key: `${kind}:${first}:${second ?? ''}`,
        root: workspace,
        projectRoot: options.root,
        label,
      })
      sendJson({
        response,
        status: 200,
        body: { port: preview.port, error: preview.error ?? null },
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)$/,
    handle: async ({ response, conversationRunner, match: agentConversationRoute }) => {
      sendJson({
        response,
        status: 200,
        body: await conversationRunner.inspect({
          conversationId: agentConversationRoute[1],
        }),
      })
    },
  },
  {
    method: 'DELETE',
    path: /^\/api\/agent-conversations\/([A-Za-z0-9-]+)$/,
    handle: async ({
      response,
      previews,
      conversationRunner,
      match: agentConversationRoute,
    }) => {
      const removed = await conversationRunner.remove({
        conversationId: agentConversationRoute[1],
      })
      previews.stop({ key: `conversation:${agentConversationRoute[1]}:` })
      sendJson({ response, status: 200, body: removed })
    },
  },
  {
    method: 'GET',
    path: '/api/agent-conversations',
    handle: async ({ response, options }) => {
      sendJson({
        response,
        status: 200,
        body: await listAgentConversations({ root: options.root }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/agent-conversations',
    handle: async ({ request, response, requestedWorkspace, options, workspaces }) => {
      const parsed = createAgentConversationBodySchema.safeParse(
        await readBody({ request }),
      )
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an active agent type to start a conversation.',
        })
      const type = await getAgentType({ root: options.root, id: parsed.data.typeId })
      if (!isStartableAgentType({ type }))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            'The Agent Center type only starts conversations from a feature. Choose a custom type to start a general conversation.',
        })
      if (type.archivedAt)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            'This agent type is archived. Choose an active type for a new conversation.',
        })
      const typeDefault = await resolveAgentTypeModelDefault({
        root: options.root,
        typeId: type.id,
        builtIn: Boolean(type.builtIn),
        typeModelId: type.defaultModelId,
        typeEffort: type.defaultEffort,
      })
      const model = await resolveEnabledAgentModel({
        root: options.root,
        modelId: parsed.data.modelId ?? typeDefault.modelId,
      })
      const effort = parsed.data.effort ?? typeDefault.effort
      assertSupportedEffort({ model, effort })
      const workspace = await workspaces.resolve(requestedWorkspace)
      const conversation = await createAgentConversation({
        root: options.root,
        input: {
          ...parsed.data,
          modelId: model.id,
          effort,
          workspaceId: workspace.id,
          ...(workspace.branch ? { workspaceBranch: workspace.branch } : {}),
        },
      })
      sendJson({ response, status: 201, body: { conversation } })
    },
  },
  {
    method: 'GET',
    path: '/api/composer/files',
    handle: async ({ response, url, options }) => {
      sendJson({
        response,
        status: 200,
        body: {
          files: await listComposerFiles({
            root: options.root,
            query: url.searchParams.get('q') ?? '',
          }),
        },
      })
    },
  },
  {
    method: 'GET',
    path: '/api/composer/skills',
    handle: async ({ response, options }) => {
      sendJson({
        response,
        status: 200,
        body: { skills: await listComposerSkills({ root: options.root }) },
      })
    },
  },
]
