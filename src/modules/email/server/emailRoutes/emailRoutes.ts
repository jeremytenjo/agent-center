import { createHash } from 'node:crypto'
import { z } from 'zod'

import {
  createAgentConversation,
  setAgentConversationSubject,
} from '../../../../core/agents/agentConversations/agentConversations'
import { runModelPrompt } from '../../../../core/agents/runModelPrompt/runModelPrompt'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../../../schemas/agentType.schema'
import {
  connectEmailCliSchema,
  EMAIL_CONVERSATION_ID_PREFIX,
  emailAgentSearchInputSchema,
  emailFolderSchema,
  emailThreadActionSchema,
  modifyEmailLabelsSchema,
  replyEmailSchema,
  sendEmailSchema,
  updateEmailSettingsSchema,
} from '../../../../schemas/email.schema'
import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import {
  getEmailAttachment,
  getEmailThread,
} from '../../core/emailOperations/emailOperations'
import {
  replyEmailThread,
  sendEmailMessage,
} from '../../core/emailOperations/sendEmail/sendEmail'
import {
  archiveEmailThread,
  unarchiveEmailThread,
  modifyEmailThreadLabels,
  trashEmailThread,
  untrashEmailThread,
} from '../../core/emailOperations/emailThreadLabels/emailThreadLabels'
import { listEmailThreads } from '../../core/emailOperations/listEmailThreads/listEmailThreads'
import {
  connectEmailCliAccount,
  disconnectEmailAccount,
  findEmailAccount,
  listEmailAccounts,
} from '../../core/emailAccounts/emailAccounts'
import {
  getEmailContactPhoto,
  listEmailContactPhotos,
} from '../../core/emailContactPhotos/emailContactPhotos'
import {
  getEmailSettings,
  resolveEmailAgentModel,
  updateEmailSettings,
} from '../../core/emailSettings/emailSettings'
import { runEmailAgentSearch } from '../../core/emailAgentSearch/emailAgentSearch'
import { searchEmailContacts } from '../../core/emailContacts/emailContacts'

const emailRoot = (props: RouteProps): string =>
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT?.trim() || props.options.root

const accountPath = /^\/api\/email\/accounts\/([a-z0-9][a-z0-9-]{0,119})$/
const threadPath = (suffix = '') =>
  new RegExp(`^/api/email/threads/([A-Za-z0-9_-]{1,200})${suffix}$`)

const attachmentPath = threadPath(
  '/messages/([A-Za-z0-9_-]{1,200})/attachments/(\\d{1,4})',
)

const EMAIL_ATTACHMENT_BODY_LIMIT = 36 * 1024 * 1024

const parse = async <T>(props: {
  schema: z.ZodType<T>
  request: RouteProps['request']
  maxBytes?: number
}): Promise<T> => {
  const parsed = props.schema.safeParse(
    await readBody({
      request: props.request,
      ...(props.maxBytes !== undefined ? { maxBytes: props.maxBytes } : {}),
    }),
  )
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: parsed.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
        .join('; '),
    })
  return parsed.data
}

const emailThreadConversationSchema = z
  .object({
    accountId: z.string().min(1).max(120),
    subject: z.string().trim().max(200).optional(),
  })
  .strict()

const emailContactQuerySchema = z
  .object({
    accountId: z.string().min(1).max(120),
    q: z.string().max(100),
  })
  .strict()

const emailContactPhotoQuerySchema = z
  .object({
    accountId: z.string().min(1).max(120),
    email: z.string().trim().min(3).max(320),
  })
  .strict()

const emailConversationId = (props: { accountId: string; threadId: string }): string =>
  `${EMAIL_CONVERSATION_ID_PREFIX}${createHash('sha256')
    .update(`${props.accountId}:${props.threadId}`)
    .digest('hex')
    .slice(0, 16)}`

const send = (props: RouteProps, body: unknown) =>
  sendJson({ response: props.response, status: 200, body })

const changed = (props: RouteProps) =>
  props.broadcast({ type: 'email-changed', at: new Date().toISOString() })

export const emailRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/email/accounts',
    handle: async (props) =>
      send(props, await listEmailAccounts({ root: emailRoot(props) })),
  },
  {
    method: 'POST',
    path: '/api/email/accounts',
    handle: async (props) => {
      const input = await parse({
        schema: connectEmailCliSchema,
        request: props.request,
      })
      const result = await connectEmailCliAccount({
        root: emailRoot(props),
        cli: input.cli,
        ...(input.account ? { account: input.account } : {}),
        ...(input.label ? { label: input.label } : {}),
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'DELETE',
    path: accountPath,
    handle: async (props) => {
      const id = accountPath.exec(props.url.pathname)![1]!
      const result = await disconnectEmailAccount({ root: emailRoot(props), id })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'GET',
    path: '/api/email/threads',
    handle: async (props) => {
      const accountId = props.url.searchParams.get('accountId')?.trim() ?? ''
      if (!accountId)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Pass ?accountId= to list email threads.',
        })
      const folderParsed = emailFolderSchema.safeParse(
        props.url.searchParams.get('folder') ?? 'inbox',
      )
      const folder = folderParsed.success ? folderParsed.data : 'inbox'
      const query = props.url.searchParams.get('q') ?? undefined
      const pageToken = props.url.searchParams.get('pageToken') ?? undefined
      const maxResultsRaw = Number(props.url.searchParams.get('maxResults') ?? '25')
      const maxResults = Number.isFinite(maxResultsRaw) ? maxResultsRaw : 25
      send(
        props,
        await listEmailThreads({
          root: emailRoot(props),
          accountId,
          folder,
          ...(query ? { query } : {}),
          ...(pageToken ? { pageToken } : {}),
          maxResults,
        }),
      )
    },
  },
  {
    method: 'GET',
    path: threadPath(),
    handle: async (props) => {
      const threadId = threadPath().exec(props.url.pathname)![1]!
      const accountId = props.url.searchParams.get('accountId')?.trim() ?? ''
      if (!accountId)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Pass ?accountId= to read an email thread.',
        })
      send(props, await getEmailThread({ root: emailRoot(props), accountId, threadId }))
    },
  },
  {
    // Bytes only, always as a download: the client knows the type from the
    // thread and previews it from a Blob, so an attachment never renders on
    // this origin.
    method: 'GET',
    path: attachmentPath,
    handle: async (props) => {
      const [, threadId, messageId, index] = attachmentPath.exec(props.url.pathname)!
      const accountId = props.url.searchParams.get('accountId')?.trim() ?? ''
      if (!accountId)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Pass ?accountId= to read an email attachment.',
        })
      const attachment = await getEmailAttachment({
        root: emailRoot(props),
        accountId,
        threadId: threadId!,
        messageId: messageId!,
        index: Number(index),
      })
      props.response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(attachment.data.byteLength),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(attachment.filename)}`,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
      })
      props.response.end(attachment.data)
    },
  },
  {
    method: 'POST',
    path: threadPath('/archive'),
    handle: async (props) => {
      const threadId = threadPath('/archive').exec(props.url.pathname)![1]!
      const input = await parse({
        schema: emailThreadActionSchema,
        request: props.request,
      })
      const result = await archiveEmailThread({
        root: emailRoot(props),
        accountId: input.accountId,
        threadId,
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: threadPath('/unarchive'),
    handle: async (props) => {
      const threadId = threadPath('/unarchive').exec(props.url.pathname)![1]!
      const input = await parse({
        schema: emailThreadActionSchema,
        request: props.request,
      })
      const result = await unarchiveEmailThread({
        root: emailRoot(props),
        accountId: input.accountId,
        threadId,
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: threadPath('/trash'),
    handle: async (props) => {
      const threadId = threadPath('/trash').exec(props.url.pathname)![1]!
      const input = await parse({
        schema: emailThreadActionSchema,
        request: props.request,
      })
      const result = await trashEmailThread({
        root: emailRoot(props),
        accountId: input.accountId,
        threadId,
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: threadPath('/untrash'),
    handle: async (props) => {
      const threadId = threadPath('/untrash').exec(props.url.pathname)![1]!
      const input = await parse({
        schema: emailThreadActionSchema,
        request: props.request,
      })
      const result = await untrashEmailThread({
        root: emailRoot(props),
        accountId: input.accountId,
        threadId,
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: threadPath('/labels'),
    handle: async (props) => {
      const threadId = threadPath('/labels').exec(props.url.pathname)![1]!
      const input = await parse({
        schema: modifyEmailLabelsSchema,
        request: props.request,
      })
      const result = await modifyEmailThreadLabels({
        root: emailRoot(props),
        accountId: input.accountId,
        threadId,
        ...(input.unread !== undefined ? { unread: input.unread } : {}),
        ...(input.starred !== undefined ? { starred: input.starred } : {}),
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: threadPath('/reply'),
    handle: async (props) => {
      const threadId = threadPath('/reply').exec(props.url.pathname)![1]!
      const input = await parse({
        schema: replyEmailSchema,
        request: props.request,
        maxBytes: EMAIL_ATTACHMENT_BODY_LIMIT,
      })
      const result = await replyEmailThread({
        root: emailRoot(props),
        accountId: input.accountId,
        threadId,
        body: input.body,
        ...(input.to ? { to: input.to } : {}),
        ...(input.cc ? { cc: input.cc } : {}),
        ...(input.replyAll !== undefined ? { replyAll: input.replyAll } : {}),
        ...(input.reviewedTarget ? { reviewedTarget: input.reviewedTarget } : {}),
        ...(input.subject ? { subject: input.subject } : {}),
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: threadPath('/conversation'),
    handle: async (props) => {
      const threadId = threadPath('/conversation').exec(props.url.pathname)![1]!
      const input = await parse({
        schema: emailThreadConversationSchema,
        request: props.request,
      })
      const id = emailConversationId({ accountId: input.accountId, threadId })
      const title = input.subject?.trim()
        ? `Email: ${input.subject.trim()}`.slice(0, 120)
        : 'Email conversation'
      const root = emailRoot(props)
      const subject = { kind: 'email' as const, accountId: input.accountId, threadId }
      const conversation = await createAgentConversation({
        root,
        id,
        input: {
          typeId: PERSONAL_ASSISTANT_TYPE_ID,
          title,
          subject,
        },
      })
      send(props, {
        conversation: conversation.subject
          ? conversation
          : await setAgentConversationSubject({ root, id, subject }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/email/settings',
    handle: async (props) =>
      send(props, await getEmailSettings({ root: emailRoot(props) })),
  },
  {
    method: 'POST',
    path: '/api/email/settings',
    handle: async (props) => {
      const input = await parse({
        schema: updateEmailSettingsSchema,
        request: props.request,
      })
      send(props, await updateEmailSettings({ root: emailRoot(props), input }))
    },
  },
  {
    method: 'POST',
    path: '/api/email/agent-search',
    handle: async (props) => {
      const input = await parse({
        schema: emailAgentSearchInputSchema,
        request: props.request,
      })
      const root = emailRoot(props)
      const { account } = await findEmailAccount({ root, accountId: input.accountId })
      const model = await resolveEmailAgentModel({ root })
      send(
        props,
        await runEmailAgentSearch({
          request: input.request,
          ...(account.email ? { accountEmail: account.email } : {}),
          runPrompt: ({ prompt }) =>
            runModelPrompt({
              root,
              modelId: model.modelId,
              effort: model.effort,
              prompt,
              missingModelMessage:
                'Choose an enabled model for the email agent in Settings, Email.',
            }),
          listThreads: ({ query, maxResults }) =>
            listEmailThreads({
              root,
              accountId: input.accountId,
              folder: 'all',
              query,
              maxResults,
            }),
          readThread: ({ threadId }) =>
            getEmailThread({ root, accountId: input.accountId, threadId }),
        }),
      )
    },
  },
  {
    method: 'GET',
    path: '/api/email/contacts',
    handle: async (props) => {
      const input = emailContactQuerySchema.safeParse({
        accountId: props.url.searchParams.get('accountId') ?? '',
        q: props.url.searchParams.get('q') ?? '',
      })
      if (!input.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Contact search needs an accountId and a query under 100 characters.',
        })
      send(
        props,
        await searchEmailContacts({
          root: emailRoot(props),
          accountId: input.data.accountId,
          query: input.data.q,
        }),
      )
    },
  },
  {
    method: 'GET',
    path: '/api/email/contact-photos',
    handle: async (props) => {
      const accountId = props.url.searchParams.get('accountId')?.trim() ?? ''
      if (!accountId)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Pass ?accountId= to list contact photos.',
        })
      send(
        props,
        await listEmailContactPhotos({
          root: emailRoot(props),
          accountId,
        }),
      )
    },
  },
  {
    method: 'GET',
    path: '/api/email/contact-photo',
    handle: async (props) => {
      const input = emailContactPhotoQuerySchema.safeParse({
        accountId: props.url.searchParams.get('accountId') ?? '',
        email: props.url.searchParams.get('email') ?? '',
      })
      if (!input.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Pass ?accountId= and ?email= to load a contact photo.',
        })
      const { photo } = await getEmailContactPhoto({
        root: emailRoot(props),
        accountId: input.data.accountId,
        email: input.data.email,
      })
      if (!photo) {
        props.response.writeHead(404, {
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        })
        props.response.end()
        return
      }
      props.response.writeHead(200, {
        'Content-Type': photo.contentType,
        'Content-Length': String(photo.data.byteLength),
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
      })
      props.response.end(photo.data)
    },
  },
  {
    method: 'POST',
    path: '/api/email/send',
    handle: async (props) => {
      const input = await parse({
        schema: sendEmailSchema,
        request: props.request,
        maxBytes: EMAIL_ATTACHMENT_BODY_LIMIT,
      })
      const result = await sendEmailMessage({
        root: emailRoot(props),
        accountId: input.accountId,
        to: input.to,
        ...(input.cc ? { cc: input.cc } : {}),
        ...(input.bcc ? { bcc: input.bcc } : {}),
        subject: input.subject,
        body: input.body,
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      })
      changed(props)
      send(props, result)
    },
  },
]
