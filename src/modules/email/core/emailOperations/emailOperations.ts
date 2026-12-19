import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type {
  EmailFolder,
  EmailMessage,
  EmailThreadSummary,
} from '../../../../schemas/email.schema'
import {
  getValidGmailAccessToken,
  GMAIL_KEYCHAIN_ACCOUNT,
  type EmailStoredAccount,
} from '../../../personalConnections/core'
import { findEmailAccount } from '../emailAccounts/emailAccounts'

const runExec = promisify(execFile)
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me'

type GmailHeader = { name?: string; value?: string }
type GmailPart = {
  mimeType?: string
  filename?: string
  body?: { data?: string; size?: number }
  parts?: GmailPart[]
}
type GmailApiMessage = {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  payload?: GmailPart & { headers?: GmailHeader[] }
}
type GmailApiThread = {
  id: string
  snippet?: string
  messages?: GmailApiMessage[]
}

const header = (headers: GmailHeader[] | undefined, name: string): string =>
  headers?.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? ''

const decodeBase64Url = (data: string): string =>
  Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

const encodeBase64Url = (value: string): string =>
  Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const stripHtml = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()

function extractBodyAndAttachments(props: { payload?: GmailPart }): {
  body: string
  attachments: { filename: string; mimeType: string; size: number }[]
} {
  const plainParts: string[] = []
  const htmlParts: string[] = []
  const attachments: { filename: string; mimeType: string; size: number }[] = []

  const visit = (part: GmailPart | undefined): void => {
    if (!part) return
    if (part.filename) {
      attachments.push({
        filename: part.filename,
        mimeType: part.mimeType ?? 'application/octet-stream',
        size: part.body?.size ?? 0,
      })
    }
    if (part.body?.data) {
      const decoded = decodeBase64Url(part.body.data)
      if (part.mimeType === 'text/plain') plainParts.push(decoded)
      else if (part.mimeType === 'text/html') htmlParts.push(stripHtml(decoded))
    }
    part.parts?.forEach(visit)
  }

  visit(props.payload)
  const raw = plainParts.length ? plainParts.join('\n\n') : htmlParts.join('\n\n')
  return { body: raw.trim().slice(0, 64_000), attachments }
}

function toEmailMessage(props: { message: GmailApiMessage }): {
  message: EmailMessage
} {
  const raw = props.message
  const headers = raw.payload?.headers
  const extracted = extractBodyAndAttachments({ payload: raw.payload })
  const cc = header(headers, 'Cc')
  const messageIdHeader = header(headers, 'Message-ID')
  const references = header(headers, 'References')
  return {
    message: {
      id: raw.id,
      threadId: raw.threadId,
      from: header(headers, 'From'),
      to: header(headers, 'To'),
      ...(cc ? { cc } : {}),
      subject: header(headers, 'Subject') || '(no subject)',
      date: header(headers, 'Date'),
      snippet: raw.snippet ?? '',
      body: extracted.body,
      ...(messageIdHeader ? { messageIdHeader } : {}),
      ...(references ? { references } : {}),
      labelIds: raw.labelIds ?? [],
      attachments: extracted.attachments,
    },
  }
}

function toThreadSummary(props: { thread: GmailApiThread }): {
  summary: EmailThreadSummary
} {
  const messages = props.thread.messages ?? []
  const latest = messages[messages.length - 1]
  const first = messages[0]
  const headers = latest?.payload?.headers ?? first?.payload?.headers
  const allLabels = new Set(messages.flatMap((item) => item.labelIds ?? []))
  return {
    summary: {
      id: props.thread.id,
      subject:
        header(first?.payload?.headers, 'Subject') ||
        header(headers, 'Subject') ||
        '(no subject)',
      snippet: latest?.snippet ?? props.thread.snippet ?? '',
      from: header(latest?.payload?.headers, 'From') || header(headers, 'From'),
      to: header(latest?.payload?.headers, 'To') || header(headers, 'To'),
      date: header(latest?.payload?.headers, 'Date') || header(headers, 'Date'),
      messageCount: Math.max(messages.length, 1),
      unread: allLabels.has('UNREAD'),
      starred: allLabels.has('STARRED'),
      labelIds: [...allLabels],
    },
  }
}

/** Builds a Gmail search query from a folder selection and optional search string. */
export function buildEmailQuery(props: {
  folder: EmailFolder
  query?: string
}): { query: string } {
  const folderFilter: Record<EmailFolder, string> = {
    inbox: 'in:inbox',
    unread: 'in:inbox is:unread',
    starred: 'is:starred',
    sent: 'in:sent',
    trash: 'in:trash',
    all: '',
  }
  const parts = [folderFilter[props.folder], props.query?.trim() ?? ''].filter(Boolean)
  return { query: parts.join(' ') }
}

/** Builds an RFC 2822 raw base64url email payload. */
export function buildRawEmail(props: {
  to: string
  subject: string
  body: string
  inReplyTo?: string
  references?: string
}): { raw: string } {
  const lines = [
    `To: ${props.to}`,
    `Subject: ${props.subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    ...(props.inReplyTo ? [`In-Reply-To: ${props.inReplyTo}`] : []),
    ...(props.references ? [`References: ${props.references}`] : []),
    '',
    props.body,
  ]
  return { raw: encodeBase64Url(lines.join('\r\n')) }
}

async function oauthRequest<T>(props: {
  account: EmailStoredAccount
  method: 'GET' | 'POST'
  path: string
  body?: unknown
}): Promise<T> {
  const keychainKey =
    props.account.id === 'default' ? GMAIL_KEYCHAIN_ACCOUNT : props.account.id
  const { accessToken } = await getValidGmailAccessToken({ account: keychainKey })
  const response = await fetch(`${GMAIL_API}${props.path}`, {
    method: props.method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(props.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(props.body !== undefined ? { body: JSON.stringify(props.body) } : {}),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Gmail API answered ${response.status}: ${text.slice(0, 240)}`,
    })
  }
  return (await response.json()) as T
}

async function runGws<T>(props: {
  account: EmailStoredAccount
  argv: string[]
}): Promise<T> {
  const binary = props.account.binaryPath || 'gws'
  const { stdout } = await runExec(binary, props.argv, {
    timeout: 25_000,
    maxBuffer: 10 * 1024 * 1024,
  })
  const trimmed = stdout.trim()
  if (!trimmed) return {} as T
  return JSON.parse(trimmed) as T
}

async function runGog<T>(props: {
  account: EmailStoredAccount
  argv: string[]
}): Promise<T> {
  const binary = props.account.binaryPath || 'gog'
  const accountFlags = props.account.email ? ['--account', props.account.email] : []
  const { stdout } = await runExec(binary, [...props.argv, ...accountFlags], {
    timeout: 25_000,
    maxBuffer: 10 * 1024 * 1024,
  })
  const trimmed = stdout.trim()
  if (!trimmed) return {} as T
  return JSON.parse(trimmed) as T
}

async function gmailCall<T>(props: {
  account: EmailStoredAccount
  oauth: { method: 'GET' | 'POST'; path: string; body?: unknown }
  gws: string[]
  gog?: string[]
}): Promise<T> {
  if (props.account.mode === 'oauth') {
    return oauthRequest<T>({
      account: props.account,
      method: props.oauth.method,
      path: props.oauth.path,
      body: props.oauth.body,
    })
  }
  if (props.account.cli === 'gws') {
    return runGws<T>({ account: props.account, argv: props.gws })
  }
  if (props.account.cli === 'gog' && props.gog) {
    return runGog<T>({ account: props.account, argv: props.gog })
  }
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `The "${props.account.cli ?? props.account.mode}" connection does not support this email action yet. Connect Gmail via gws or Google OAuth.`,
  })
}

/** Lists threads for a connected email account. */
export async function listEmailThreads(props: {
  root: string
  accountId: string
  folder?: EmailFolder
  query?: string
  pageToken?: string
  maxResults?: number
}): Promise<{ threads: EmailThreadSummary[]; nextPageToken?: string }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const limit = Math.min(Math.max(props.maxResults ?? 25, 1), 50)
  const { query } = buildEmailQuery({
    folder: props.folder ?? 'inbox',
    query: props.query,
  })
  const listParams: Record<string, unknown> = {
    userId: 'me',
    maxResults: limit,
    ...(query ? { q: query } : {}),
    ...(props.pageToken ? { pageToken: props.pageToken } : {}),
  }
  const urlParams = new URLSearchParams({
    maxResults: String(limit),
    ...(query ? { q: query } : {}),
    ...(props.pageToken ? { pageToken: props.pageToken } : {}),
  })
  const listed = await gmailCall<{
    threads?: { id: string }[]
    nextPageToken?: string
  }>({
    account,
    oauth: { method: 'GET', path: `/threads?${urlParams}` },
    gws: ['gmail', 'users', 'threads', 'list', '--params', JSON.stringify(listParams)],
    gog: ['gmail', 'search', query || 'in:inbox', '--max', String(limit), '--json'],
  })
  const ids = (listed.threads ?? []).slice(0, limit)
  const summaries = await Promise.all(
    ids.map(async (item): Promise<EmailThreadSummary> => {
      const thread = await gmailCall<GmailApiThread>({
        account,
        oauth: {
          method: 'GET',
          path: `/threads/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
        },
        gws: [
          'gmail',
          'users',
          'threads',
          'get',
          '--params',
          JSON.stringify({
            userId: 'me',
            id: item.id,
            format: 'metadata',
            metadataHeaders: ['From', 'To', 'Subject', 'Date'],
          }),
        ],
        gog: ['gmail', 'thread', item.id, '--json'],
      })
      return toThreadSummary({ thread }).summary
    }),
  )
  return {
    threads: summaries,
    ...(listed.nextPageToken ? { nextPageToken: listed.nextPageToken } : {}),
  }
}

/** Reads every message in an email thread. */
export async function getEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ messages: EmailMessage[] }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const raw = await gmailCall<GmailApiThread>({
    account,
    oauth: {
      method: 'GET',
      path: `/threads/${encodeURIComponent(props.threadId)}?format=full`,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      'get',
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId, format: 'full' }),
    ],
    gog: ['gmail', 'thread', props.threadId, '--json'],
  })
  return {
    messages: (raw.messages ?? []).map(
      (message) => toEmailMessage({ message }).message,
    ),
  }
}

/** Archives a thread by removing the INBOX label. */
export async function archiveEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ archived: true }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const body = { removeLabelIds: ['INBOX'] }
  await gmailCall<unknown>({
    account,
    oauth: {
      method: 'POST',
      path: `/threads/${encodeURIComponent(props.threadId)}/modify`,
      body,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      'modify',
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId }),
      '--json',
      JSON.stringify(body),
    ],
  })
  return { archived: true }
}

/** Moves a thread to Trash. */
export async function trashEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ trashed: true }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  await gmailCall<unknown>({
    account,
    oauth: {
      method: 'POST',
      path: `/threads/${encodeURIComponent(props.threadId)}/trash`,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      'trash',
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId }),
    ],
  })
  return { trashed: true }
}

/** Updates UNREAD and/or STARRED labels on a thread. */
export async function modifyEmailThreadLabels(props: {
  root: string
  accountId: string
  threadId: string
  unread?: boolean
  starred?: boolean
}): Promise<{ updated: true }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const addLabelIds: string[] = []
  const removeLabelIds: string[] = []
  if (props.unread === true) addLabelIds.push('UNREAD')
  if (props.unread === false) removeLabelIds.push('UNREAD')
  if (props.starred === true) addLabelIds.push('STARRED')
  if (props.starred === false) removeLabelIds.push('STARRED')
  if (!addLabelIds.length && !removeLabelIds.length) return { updated: true }
  const body = {
    ...(addLabelIds.length ? { addLabelIds } : {}),
    ...(removeLabelIds.length ? { removeLabelIds } : {}),
  }
  await gmailCall<unknown>({
    account,
    oauth: {
      method: 'POST',
      path: `/threads/${encodeURIComponent(props.threadId)}/modify`,
      body,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      'modify',
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId }),
      '--json',
      JSON.stringify(body),
    ],
  })
  return { updated: true }
}

/** Replies to an existing email thread, preserving threading headers. */
export async function replyEmailThread(props: {
  root: string
  accountId: string
  threadId: string
  body: string
  to?: string
  subject?: string
}): Promise<{ sent: true; id?: string }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const { messages } = await getEmailThread({
    root: props.root,
    accountId: props.accountId,
    threadId: props.threadId,
  })
  const latest = messages[messages.length - 1]
  const to = props.to?.trim() || latest?.from || ''
  if (!to)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Choose a recipient to reply to.',
    })
  const baseSubject = props.subject?.trim() || latest?.subject || '(no subject)'
  const subject = /^re:/i.test(baseSubject) ? baseSubject : `Re: ${baseSubject}`
  const references = [latest?.references, latest?.messageIdHeader]
    .filter(Boolean)
    .join(' ')
  const { raw } = buildRawEmail({
    to,
    subject,
    body: props.body,
    ...(latest?.messageIdHeader ? { inReplyTo: latest.messageIdHeader } : {}),
    ...(references ? { references } : {}),
  })
  const payload = { raw, threadId: props.threadId }
  const result = await gmailCall<{ id?: string }>({
    account,
    oauth: { method: 'POST', path: '/messages/send', body: payload },
    gws: [
      'gmail',
      'users',
      'messages',
      'send',
      '--params',
      JSON.stringify({ userId: 'me' }),
      '--json',
      JSON.stringify(payload),
    ],
  })
  return { sent: true, ...(result.id ? { id: result.id } : {}) }
}

/** Sends a new email message. */
export async function sendEmailMessage(props: {
  root: string
  accountId: string
  to: string
  subject: string
  body: string
}): Promise<{ sent: true; id?: string }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const { raw } = buildRawEmail({
    to: props.to,
    subject: props.subject,
    body: props.body,
  })
  const payload = { raw }
  const result = await gmailCall<{ id?: string }>({
    account,
    oauth: { method: 'POST', path: '/messages/send', body: payload },
    gws: [
      'gmail',
      'users',
      'messages',
      'send',
      '--params',
      JSON.stringify({ userId: 'me' }),
      '--json',
      JSON.stringify(payload),
    ],
  })
  return { sent: true, ...(result.id ? { id: result.id } : {}) }
}
