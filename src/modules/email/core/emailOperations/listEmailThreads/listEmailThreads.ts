import {
  type ListedGmailThread,
  type ThreadSummaryCache,
  THREAD_SUMMARY_CACHE_LIMIT,
  threadSummaryCache,
} from '../threadSummaryCache/threadSummaryCache'
import {
  type GmailApiThread,
  toThreadSummary,
} from '../utils/gmailMessages/gmailMessages'
import type { EmailThreadSummary, EmailFolder } from '../../../../../schemas/email.schema'
import { findEmailAccount } from '../../emailAccounts/emailAccounts'
import { gmailCall } from '../utils/gmailCall/gmailCall'
import { readArchivedSentThreads } from '../../archivedSentThreads/archivedSentThreads'

/**
 * Gmail enforces its per-user quota (15,000 units a minute) as a rolling
 * ~250 units a second, and every thread read costs 10 units, so an inbox page
 * must never fan out all of its thread reads at once.
 */
const THREAD_READ_CONCURRENCY = 4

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
