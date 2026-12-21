import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type {
  EmailFolder,
  EmailMessage,
  EmailOutgoingAttachment,
  EmailThreadSummary,
} from '../../../../schemas/email.schema'
import {
  getValidGmailAccessToken,
  GMAIL_KEYCHAIN_ACCOUNT,
  type EmailStoredAccount,
} from '../../../personalConnections/core'
import { buildRawEmail } from '../buildRawEmail/buildRawEmail'
import { uploadGmailMime } from '../uploadGmailMime/uploadGmailMime'
import { findEmailAccount } from '../emailAccounts/emailAccounts'
import {
  findEmailAttachment,
  parseEmailPayload,
  type GmailHeader,
  type GmailPart,
} from '../parseEmailPayload/parseEmailPayload'

const runExec = promisify(execFile)
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me'
/**
 * Gmail enforces its per-user quota (15,000 units a minute) as a rolling
 * ~250 units a second, and every thread read costs 10 units, so an inbox page
 * must never fan out all of its thread reads at once.
 */
const THREAD_READ_CONCURRENCY = 4
const RATE_LIMIT_RETRIES = 3
const RATE_LIMIT_BASE_DELAY_MS = 1_000
const RATE_LIMIT_MAX_DELAY_MS = 8_000
const THREAD_SUMMARY_CACHE_LIMIT = 2_000

type GmailApiMessage = {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  raw?: string
  payload?: GmailPart & { headers?: GmailHeader[] }
}
type GmailApiThread = {
  id: string
  snippet?: string
  historyId?: string
  messages?: GmailApiMessage[]
}

/** A thread as `threads.list` returns it: `historyId` changes whenever the thread does. */
export type ListedGmailThread = { id: string; historyId?: string }

/** Thread summaries keyed by account and thread, valid while the thread's `historyId` is unchanged. */
export type ThreadSummaryCache = Map<
  string,
  { historyId: string; summary: EmailThreadSummary }
>

const threadSummaryCache: ThreadSummaryCache = new Map()

/** Runs `run` over `items` with at most `limit` calls in flight, keeping input order. */
export async function mapWithConcurrency<T, R>(props: {
  items: readonly T[]
  limit: number
  run: (item: T) => Promise<R>
}): Promise<R[]> {
  const results: R[] = []
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < props.items.length) {
      const index = next
      next += 1
      results[index] = await props.run(props.items[index] as T)
    }
  }
  const workers = Math.max(1, Math.min(props.limit, props.items.length))
  await Promise.all(Array.from({ length: workers }, () => worker()))
  return results
}

/** Whether a Gmail API failure is a rate or quota limit that is worth retrying after a pause. */
export function isGmailRateLimited(props: { status: number; body: string }): boolean {
  if (props.status === 429) return true
  if (props.status !== 403) return false
  return /rateLimitExceeded|userRateLimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|Quota exceeded/i.test(
    props.body,
  )
}

/** How long to wait before retry `attempt` (0-based), honoring a `Retry-After` header in seconds. */
export function gmailRetryDelayMs(props: {
  attempt: number
  retryAfter: string | null
}): number {
  const seconds = Number(props.retryAfter)
  if (props.retryAfter && Number.isFinite(seconds) && seconds >= 0)
    return Math.min(seconds * 1_000, RATE_LIMIT_MAX_DELAY_MS)
  const base = RATE_LIMIT_BASE_DELAY_MS * 2 ** props.attempt
  return Math.min(base + Math.floor(Math.random() * 250), RATE_LIMIT_MAX_DELAY_MS)
}

/**
 * Summarizes listed threads, reading only the threads whose `historyId` is not
 * already cached, with bounded concurrency so a page stays under Gmail's
 * per-second quota.
 */
export async function summarizeListedThreads(props: {
  accountKey: string
  listed: readonly ListedGmailThread[]
  cache: ThreadSummaryCache
  fetchThread: (id: string) => Promise<GmailApiThread>
  concurrency?: number
  /** The account's own addresses, left out of each thread's participants. */
  selfEmails?: readonly string[]
}): Promise<EmailThreadSummary[]> {
  return mapWithConcurrency({
    items: props.listed,
    limit: props.concurrency ?? THREAD_READ_CONCURRENCY,
    run: async (item) => {
      const key = `${props.accountKey}:${item.id}`
      const cached = props.cache.get(key)
      if (cached && item.historyId && cached.historyId === item.historyId) {
        // Refresh recency so the eviction below drops the least recently used.
        props.cache.delete(key)
        props.cache.set(key, cached)
        return cached.summary
      }
      const thread = await props.fetchThread(item.id)
      const { summary } = toThreadSummary({ thread, selfEmails: props.selfEmails })
      const historyId = thread.historyId ?? item.historyId
      if (historyId) {
        props.cache.delete(key)
        props.cache.set(key, { historyId, summary })
        while (props.cache.size > THREAD_SUMMARY_CACHE_LIMIT) {
          const oldest = props.cache.keys().next().value
          if (oldest === undefined) break
          props.cache.delete(oldest)
        }
      }
      return summary
    },
  })
}

const header = (headers: GmailHeader[] | undefined, name: string): string =>
  headers?.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? ''

const encodeBase64Url = (value: string): string =>
  Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

async function toEmailMessage(props: {
  message: GmailApiMessage
  account?: EmailStoredAccount
}): Promise<{
  message: EmailMessage
}> {
  const raw = props.message
  const headers = raw.payload?.headers
  const account = props.account
  const extracted = await parseEmailPayload({
    payload: raw.payload,
    raw: raw.raw,
    ...(account
      ? {
          fetchAttachment: async (attachmentId: string) =>
            (
              await fetchGmailAttachment({
                account,
                messageId: raw.id,
                attachmentId,
              })
            ).data,
        }
      : {}),
  })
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
      ...(extracted.html ? { html: extracted.html } : {}),
      ...(messageIdHeader ? { messageIdHeader } : {}),
      ...(references ? { references } : {}),
      labelIds: raw.labelIds ?? [],
      attachments: extracted.attachments,
    },
  }
}

/** Splits an address header that may list several (`To: a, "B, C" <b@x>`). */
function splitAddresses(value: string): string[] {
  return value
    .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((item) => item.trim())
    .filter(Boolean)
}

const addressKey = (value: string): string =>
  (/<([^>]+)>/.exec(value)?.[1] ?? value).trim().toLowerCase()

/**
 * Everyone in a thread except you, most recent first: the senders and
 * recipients of every message. You are the account's own address and whoever
 * sent the messages Gmail labels SENT.
 */
function threadParticipants(props: {
  messages: GmailApiMessage[]
  selfEmails: readonly string[]
}): string[] {
  const self = new Set(props.selfEmails.map((item) => item.toLowerCase()))
  for (const message of props.messages) {
    if (!message.labelIds?.includes('SENT')) continue
    const from = header(message.payload?.headers, 'From')
    if (from) self.add(addressKey(from))
  }
  const seen = new Map<string, string>()
  for (const message of [...props.messages].reverse()) {
    const headers = message.payload?.headers
    for (const name of ['From', 'To', 'Cc']) {
      for (const address of splitAddresses(header(headers, name))) {
        const key = addressKey(address)
        if (!key || self.has(key)) continue
        const known = seen.get(key)
        // Keep the form that carries a display name.
        if (known === undefined || (!known.includes('<') && address.includes('<'))) {
          seen.set(key, address)
        }
      }
    }
  }
  return [...seen.values()]
}

function toThreadSummary(props: {
  thread: GmailApiThread
  selfEmails?: readonly string[]
}): {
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
      participants: threadParticipants({ messages, selfEmails: props.selfEmails ?? [] }),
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
export function buildEmailQuery(props: { folder: EmailFolder; query?: string }): {
  query: string
} {
  const folderFilter: Record<EmailFolder, string> = {
    // Sent mail sits in the inbox too, so a thread you started shows there.
    inbox: '(in:inbox OR in:sent)',
    unread: 'in:inbox is:unread',
    starred: 'is:starred',
    sent: 'in:sent',
    trash: 'in:trash',
    all: '',
  }
  const parts = [folderFilter[props.folder], props.query?.trim() ?? ''].filter(Boolean)
  return { query: parts.join(' ') }
}

export { buildRawEmail }

async function oauthRequest<T>(props: {
  account: EmailStoredAccount
  method: 'GET' | 'POST'
  path: string
  body?: unknown
}): Promise<T> {
  const keychainKey =
    props.account.id === 'default' ? GMAIL_KEYCHAIN_ACCOUNT : props.account.id
  const { accessToken } = await getValidGmailAccessToken({ account: keychainKey })
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(`${GMAIL_API}${props.path}`, {
      method: props.method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(props.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(props.body !== undefined ? { body: JSON.stringify(props.body) } : {}),
      signal: AbortSignal.timeout(20_000),
    })
    if (response.ok) return (await response.json()) as T
    const text = await response.text().catch(() => '')
    const rateLimited = isGmailRateLimited({ status: response.status, body: text })
    if (rateLimited && attempt < RATE_LIMIT_RETRIES) {
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          gmailRetryDelayMs({
            attempt,
            retryAfter: response.headers.get('retry-after'),
          }),
        ),
      )
      continue
    }
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: rateLimited
        ? 'Gmail is limiting requests right now. Try again in a minute.'
        : `Gmail API answered ${response.status}: ${text.slice(0, 240)}`,
    })
  }
}

async function runGws<T>(props: {
  account: EmailStoredAccount
  argv: string[]
}): Promise<T> {
  const binary = props.account.binaryPath || 'gws'
  const { stdout } = await runExec(binary, props.argv, {
    timeout: 25_000,
    maxBuffer: 48 * 1024 * 1024,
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
    maxBuffer: 48 * 1024 * 1024,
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
    threads?: ListedGmailThread[]
    nextPageToken?: string
  }>({
    account,
    oauth: { method: 'GET', path: `/threads?${urlParams}` },
    gws: ['gmail', 'users', 'threads', 'list', '--params', JSON.stringify(listParams)],
    gog: [
      'gmail',
      'search',
      query || '(in:inbox OR in:sent)',
      '--max',
      String(limit),
      '--json',
    ],
  })
  const ids = (listed.threads ?? []).slice(0, limit)
  const summaries = await summarizeListedThreads({
    accountKey: account.id,
    listed: ids,
    cache: threadSummaryCache,
    selfEmails: account.email ? [account.email] : [],
    fetchThread: (id) =>
      gmailCall<GmailApiThread>({
        account,
        oauth: {
          method: 'GET',
          path: `/threads/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date`,
        },
        gws: [
          'gmail',
          'users',
          'threads',
          'get',
          '--params',
          JSON.stringify({
            userId: 'me',
            id,
            format: 'metadata',
            metadataHeaders: ['From', 'To', 'Cc', 'Subject', 'Date'],
          }),
        ],
        gog: ['gmail', 'thread', id, '--json'],
      }),
  })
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
  const raw = await readFullThread({ account, threadId: props.threadId })
  const messages = await Promise.all(
    (raw.messages ?? []).map(
      async (message) => (await toEmailMessage({ message, account })).message,
    ),
  )
  return { messages }
}

/**
 * Reads the bytes of one attachment of a message in a thread. `index` counts
 * the message's attachments in the order `getEmailThread` lists them.
 */
export async function getEmailAttachment(props: {
  root: string
  accountId: string
  threadId: string
  messageId: string
  index: number
}): Promise<{ filename: string; mimeType: string; data: Buffer }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const thread = await readFullThread({ account, threadId: props.threadId })
  const message = thread.messages?.find((item) => item.id === props.messageId)
  const { attachment } = message
    ? await findEmailAttachment({
        payload: message.payload,
        raw: message.raw,
        index: props.index,
      })
    : {}
  if (!attachment)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'That attachment is no longer in this email.',
    })
  if (attachment.data)
    return {
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      data: attachment.data,
    }
  const fetched = await fetchGmailAttachment({
    account,
    messageId: props.messageId,
    attachmentId: attachment.attachmentId ?? '',
  })
  if (!fetched.data)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Gmail returned no data for that attachment.',
    })
  return {
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    data: Buffer.from(fetched.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
  }
}

/** One attachment's base64url bytes, for a part Gmail sent only by id. */
async function fetchGmailAttachment(props: {
  account: EmailStoredAccount
  messageId: string
  attachmentId: string
}): Promise<{ data?: string }> {
  return gmailCall<{ data?: string }>({
    account: props.account,
    oauth: {
      method: 'GET',
      path: `/messages/${encodeURIComponent(props.messageId)}/attachments/${encodeURIComponent(props.attachmentId)}`,
    },
    gws: [
      'gmail',
      'users',
      'messages',
      'attachments',
      'get',
      '--params',
      JSON.stringify({
        userId: 'me',
        messageId: props.messageId,
        id: props.attachmentId,
      }),
    ],
  })
}

async function readFullThread(props: {
  account: EmailStoredAccount
  threadId: string
}): Promise<GmailApiThread> {
  return gmailCall<GmailApiThread>({
    account: props.account,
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
}

/** Applies an inbox label change to a thread. */
async function setThreadInbox(props: {
  root: string
  accountId: string
  threadId: string
  inInbox: boolean
}): Promise<void> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const body = props.inInbox ? { addLabelIds: ['INBOX'] } : { removeLabelIds: ['INBOX'] }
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
}

/** Archives a thread by removing the INBOX label. */
export async function archiveEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ archived: true }> {
  await setThreadInbox({ ...props, inInbox: false })
  return { archived: true }
}

/** Moves an archived thread back to the inbox by adding the INBOX label. */
export async function unarchiveEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ archived: false }> {
  await setThreadInbox({ ...props, inInbox: true })
  return { archived: false }
}

/** Moves a thread to Trash. */
export async function trashEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ trashed: true }> {
  await setThreadTrashed({ ...props, trashed: true })
  return { trashed: true }
}

/** Takes a thread back out of Trash, the undo of `trashEmailThread`. */
export async function untrashEmailThread(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<{ trashed: false }> {
  await setThreadTrashed({ ...props, trashed: false })
  return { trashed: false }
}

async function setThreadTrashed(props: {
  root: string
  accountId: string
  threadId: string
  trashed: boolean
}): Promise<void> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const action = props.trashed ? 'trash' : 'untrash'
  await gmailCall<unknown>({
    account,
    oauth: {
      method: 'POST',
      path: `/threads/${encodeURIComponent(props.threadId)}/${action}`,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      action,
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId }),
    ],
  })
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

async function sendMimeViaGmail(props: {
  account: EmailStoredAccount
  raw: string
  mime: string
  threadId?: string
  hasAttachments: boolean
}): Promise<{ id?: string }> {
  if (props.account.mode === 'oauth' && props.hasAttachments)
    return uploadGmailMime({
      account: props.account,
      mime: props.mime,
      ...(props.threadId ? { threadId: props.threadId } : {}),
    })
  const payload = props.threadId
    ? { raw: props.raw, threadId: props.threadId }
    : { raw: props.raw }
  return gmailCall<{ id?: string }>({
    account: props.account,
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
}

/** Replies to an existing email thread, preserving threading headers. */
export async function replyEmailThread(props: {
  root: string
  accountId: string
  threadId: string
  body: string
  to?: string
  subject?: string
  attachments?: EmailOutgoingAttachment[]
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
  const { raw, mime } = buildRawEmail({
    to,
    subject,
    body: props.body,
    ...(latest?.messageIdHeader ? { inReplyTo: latest.messageIdHeader } : {}),
    ...(references ? { references } : {}),
    ...(props.attachments?.length ? { attachments: props.attachments } : {}),
  })
  const result = await sendMimeViaGmail({
    account,
    raw,
    mime,
    threadId: props.threadId,
    hasAttachments: Boolean(props.attachments?.length),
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
  attachments?: EmailOutgoingAttachment[]
}): Promise<{ sent: true; id?: string }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const { raw, mime } = buildRawEmail({
    to: props.to,
    subject: props.subject,
    body: props.body,
    ...(props.attachments?.length ? { attachments: props.attachments } : {}),
  })
  const result = await sendMimeViaGmail({
    account,
    raw,
    mime,
    hasAttachments: Boolean(props.attachments?.length),
  })
  return { sent: true, ...(result.id ? { id: result.id } : {}) }
}
