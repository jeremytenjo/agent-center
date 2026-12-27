import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { z } from 'zod'
import { agentConversationTitleSchema } from '../../../../schemas/agentType.schema'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'

import {
  listComposerFiles,
  listComposerSkills,
} from '../../../../core/composer/composerItems'
import { resolveAgentTypeModelDefault } from '../../../../core/agents/agentModelSettings/agentModelSettings'

import {
  createAgentConversation,
  getAgentConversation,
  listAgentConversations,
} from '../../../../core/agents/agentConversations/agentConversations'

import {
  getAgentType,
  isStartableAgentType,
} from '../../../../core/agents/agentTypes/agentTypes'

import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'
import { stageUploadedAttachment } from '../../../agents/attachments/attachments'
import { conversationTurnRoutes } from './conversationTurnRoutes/conversationTurnRoutes'
import { conversationPreviewRoutes } from './conversationPreviewRoutes/conversationPreviewRoutes'
import {
  resolveEnabledAgentModel,
  assertSupportedEffort,
} from './conversationRequestSchemas/conversationRequestSchemas'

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

const conversationItemRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/chat-attachments',
    handle: async ({ request, response, url, options }) => {
      const name = url.searchParams.get('name') ?? ''
      const staged = await stageUploadedAttachment({
        root: options.root,
        name,
        stream: request,
      })
      sendJson({ response, status: 201, body: staged })
    },
  },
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
]

const conversationListRoutes: Route[] = [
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

export const conversationRoutes: Route[] = [
  ...conversationItemRoutes,
  ...conversationTurnRoutes,
  ...conversationPreviewRoutes,
  ...conversationListRoutes,
]
