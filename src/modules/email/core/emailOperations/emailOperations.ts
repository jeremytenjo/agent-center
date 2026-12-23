import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type {
  EmailFolder,
  EmailMessage,
  EmailOutgoingAttachment,
  EmailThreadSummary,
} from '../../../../schemas/email.schema'
import { type EmailStoredAccount } from '../../../personalConnections/core/gmailStore/gmailStore'
import {
  readArchivedSentThreads,
  setArchivedSentThread,
} from '../archivedSentThreads/archivedSentThreads'
import { buildRawEmail } from '../buildRawEmail/buildRawEmail'
import { uploadGmailMime } from '../uploadGmailMime/uploadGmailMime'
import { findEmailAccount } from '../emailAccounts/emailAccounts'
import { findEmailAttachment } from '../parseEmailPayload/parseEmailPayload'
import { fetchGmailAttachment, gmailCall } from './utils/gmailCall/gmailCall'
import {
  toThreadSummary,
  toEmailMessage,
  type GmailApiThread,
} from './utils/gmailMessages/gmailMessages'
export { isGmailRateLimited, gmailRetryDelayMs } from './utils/gmailCall/gmailCall'
/**
 * Gmail enforces its per-user quota (15,000 units a minute) as a rolling
 * ~250 units a second, and every thread read costs 10 units, so an inbox page
 * must never fan out all of its thread reads at once.
 */
const THREAD_READ_CONCURRENCY = 4
const THREAD_SUMMARY_CACHE_LIMIT = 2_000
/** A thread as `threads.list` returns it: `historyId` changes whenever the thread does. */
export type ListedGmailThread = { id: string; historyId?: string }

/** Thread summaries keyed by account and thread, valid while the thread's `historyId` is unchanged. */
export type ThreadSummaryCache = Map<
  string,
  { historyId: string; summary: EmailThreadSummary; inInbox: boolean }
>

const threadSummaryCache: ThreadSummaryCache = new Map()

/**
 * Drops a thread's cached summary after a change made here. Gmail's search
 * index can still report the old `historyId` for a moment, which would serve
 * the summary from before the change, so an archived thread came back.
 */
export function forgetThreadSummary(props: {
  accountKey: string
  threadId: string
  cache?: ThreadSummaryCache
}): void {
  ;(props.cache ?? threadSummaryCache).delete(`${props.accountKey}:${props.threadId}`)
}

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
  /**
   * Drops threads that are no longer in the inbox. The inbox query also
   * matches sent mail, so an archived conversation you replied to would
   * otherwise come back.
   */
  inboxOnly?: boolean
  /**
   * Threads archived locally because Gmail had no INBOX label to remove (see
   * `archivedSentThreads`). With `inboxOnly` they stay out until Gmail puts
   * them in the inbox again.
   */
  archivedSentIds?: ReadonlySet<string>
}): Promise<EmailThreadSummary[]> {
  const entries = await mapWithConcurrency({
    items: props.listed,
    limit: props.concurrency ?? THREAD_READ_CONCURRENCY,
    run: async (item) => {
      const key = `${props.accountKey}:${item.id}`
      const cached = props.cache.get(key)
      if (cached && item.historyId && cached.historyId === item.historyId) {
        // Refresh recency so the eviction below drops the least recently used.
        props.cache.delete(key)
        props.cache.set(key, cached)
        return cached
      }
      const thread = await props.fetchThread(item.id)
      const { summary, inInbox } = toThreadSummary({
        thread,
        selfEmails: props.selfEmails,
      })
      const historyId = thread.historyId ?? item.historyId
      if (historyId) {
        props.cache.delete(key)
        props.cache.set(key, { historyId, summary, inInbox })
        while (props.cache.size > THREAD_SUMMARY_CACHE_LIMIT) {
          const oldest = props.cache.keys().next().value
          if (oldest === undefined) break
          props.cache.delete(oldest)
        }
      }
      return { summary, inInbox }
    },
  })
  return entries
    .filter(
      (entry) =>
        !props.inboxOnly ||
        (entry.inInbox &&
          (entry.summary.labelIds.includes('INBOX') ||
            !props.archivedSentIds?.has(entry.summary.id))),
    )
    .map((entry) => entry.summary)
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
  const inboxOnly = (props.folder ?? 'inbox') === 'inbox'
  const summaries = await summarizeListedThreads({
    accountKey: account.id,
    listed: ids,
    cache: threadSummaryCache,
    selfEmails: account.email ? [account.email] : [],
    inboxOnly,
    ...(inboxOnly
      ? {
          archivedSentIds: await readArchivedSentThreads({
            root: props.root,
            accountId: account.id,
          }),
        }
      : {}),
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
  // A thread you started has no INBOX label to remove, so remember the
  // archive locally too; adding INBOX back makes Gmail authoritative again.
  await setArchivedSentThread({
    root: props.root,
    accountId: account.id,
    threadId: props.threadId,
    archived: !props.inInbox,
  })
  forgetThreadSummary({ accountKey: account.id, threadId: props.threadId })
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
  forgetThreadSummary({ accountKey: account.id, threadId: props.threadId })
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
  forgetThreadSummary({ accountKey: account.id, threadId: props.threadId })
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
