import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { listFeatureAgents } from '../../../../core/agents/featureAgents/featureAgents'
import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { stagedAttachmentsDirectory } from '../../../agents/attachments/attachments'
import {
  messageQueueKey,
  readMessageQueueStore,
  type MessageQueueTarget,
} from '../../../agents/messageQueue/messageQueueStore/messageQueueStore'
import type { MessageQueueRequest } from '../../../agents/runtimeRecovery/utils/messageQueueCoordination/messageQueueRequest'
import { readBody, sendJson } from '../../http/http'
import { serveAttachmentFile } from '../../http/serveAttachmentFile'
import { invalidOnFailure, parseOrInvalid } from '../../invalidArguments/invalidArguments'
import type { Route, RouteProps } from '../../routeContext/routeContext'

const QUEUE_SUFFIX = String.raw`\/queue(?:\/(resume)|\/([a-f0-9-]{36})(?:\/(send)|\/attachments\/(\d{1,2}))?)?$`
const conversationPath = new RegExp(
  String.raw`^\/api\/agent-conversations\/([A-Za-z0-9-]+)` + QUEUE_SUFFIX,
)
const featureAgentPath = new RegExp(
  String.raw`^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)` +
    QUEUE_SUFFIX,
)

const queueBodySchema = z
  .object({
    message: z.string().max(12000),
    attachments: z
      .array(
        z
          .object({
            name: z.string().min(1).max(255),
            uploadId: z.string().regex(/^[a-f0-9-]{36}$/),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    queuedAt: z.string().max(40).optional(),
  })
  .strict()

/** The parts of a queue path after its target: `/resume`, `/<id>`, `/<id>/send`, `/<id>/attachments/<n>`. */
type QueuePath = {
  resume?: string
  messageId?: string
  send?: string
  attachment?: string
}

/** Which queue action a method and path name, reading the body when it has one. */
async function queueRequest(props: {
  route: RouteProps
  path: QueuePath
}): Promise<MessageQueueRequest['request'] | null> {
  const { request } = props.route
  const { resume, messageId, send, attachment } = props.path
  if (attachment) return null
  if (!messageId) {
    if (resume) return request.method === 'POST' ? { action: 'resume' } : null
    if (request.method === 'GET') return { action: 'view' }
    if (request.method !== 'POST') return null
    const body = parseOrInvalid({
      schema: queueBodySchema,
      body: await readBody({ request }),
      message: 'Write a message or attach a file before queueing.',
    })
    return {
      action: 'enqueue',
      message: body.message,
      attachments: body.attachments ?? [],
      ...(body.queuedAt ? { queuedAt: body.queuedAt } : {}),
    }
  }
  if (send) return request.method === 'POST' ? { action: 'sendNow', messageId } : null
  if (request.method === 'DELETE') return { action: 'remove', messageId }
  if (request.method !== 'POST') return null
  const body = parseOrInvalid({
    schema: queueBodySchema.pick({ message: true }),
    body: await readBody({ request }),
    message: 'Write the queued message.',
  })
  return { action: 'update', messageId, message: body.message }
}

/** Streams one attachment of a queued message from its staged upload. */
async function serveQueuedAttachment(props: {
  route: RouteProps
  target: MessageQueueTarget
  messageId: string
  index: number
}): Promise<void> {
  const root = props.route.options.root
  const store = await readMessageQueueStore({ root })
  const file = store.queues[messageQueueKey(props.target)]?.messages.find(
    (message) => message.id === props.messageId,
  )?.attachments[props.index]
  const path = file ? join(stagedAttachmentsDirectory({ root }), file.uploadId) : null
  const info = path ? await stat(path).catch(() => null) : null
  if (!file || !path || !info?.isFile())
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Attachment not found.',
    })
  serveAttachmentFile({
    request: props.route.request,
    response: props.route.response,
    path,
    size: info.size,
    name: file.name,
    preview: props.route.url.searchParams.get('preview') === '1',
    sandbox: true,
  })
}

async function handleQueue(props: {
  route: RouteProps
  target: MessageQueueTarget
  path: QueuePath
}): Promise<void> {
  const { route, target, path } = props
  if (path.attachment && path.messageId && route.request.method === 'GET')
    return serveQueuedAttachment({
      route,
      target,
      messageId: path.messageId,
      index: Number(path.attachment),
    })
  const request = await queueRequest({ route, path })
  if (!request)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Unsupported message queue request.',
    })
  const result = await invalidOnFailure('The message queue request failed.', () =>
    route.conversationRunner.messageQueue({ target, request }),
  )
  if (request.action !== 'view')
    announceMessageQueueChange({ broadcast: route.broadcast })
  sendJson({ response: route.response, status: 200, body: result })
}

/**
 * Tells every open device that a queue changed, so a message queued on the
 * phone shows on the Mac at once. Conversation views and feature chat views
 * both refetch on this event.
 */
export function announceMessageQueueChange(props: {
  broadcast: RouteProps['broadcast']
}): void {
  props.broadcast({ type: 'agent-conversations-changed', at: new Date().toISOString() })
}

const pathParts = (match: RegExpMatchArray, offset: number): QueuePath => ({
  resume: match[offset],
  messageId: match[offset + 1],
  send: match[offset + 2],
  attachment: match[offset + 3],
})

/**
 * The server message queue of a conversation or a feature's chat agent: list,
 * queue, edit, delete, send one now, and resume after Stop or a failed send.
 * The runtime supervisor sends queued messages as the agent becomes idle, for
 * every provider.
 */
export const messageQueueRoutes: Route[] = [
  {
    path: conversationPath,
    handle: async (route) => {
      const conversationId = route.match[1]
      await invalidOnFailure('Conversation not found.', () =>
        getAgentConversation({ root: route.options.root, id: conversationId }),
      )
      await handleQueue({
        route,
        target: { kind: 'conversation', conversationId },
        path: pathParts(route.match, 2),
      })
    },
  },
  {
    path: featureAgentPath,
    handle: async (route) => {
      const [, featureId, agentId] = route.match
      const { agents } = await listFeatureAgents({ root: route.options.root, featureId })
      if (!agents.some((agent) => agent.id === agentId))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'The selected agent no longer exists.',
        })
      await handleQueue({
        route,
        target: { kind: 'featureAgent', featureId, agentId },
        path: pathParts(route.match, 3),
      })
    },
  },
]
