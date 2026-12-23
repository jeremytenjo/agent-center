import type { EmailThreadSummary } from '../../../../../schemas/email.schema'

export const THREAD_SUMMARY_CACHE_LIMIT = 2_000

/** A thread as `threads.list` returns it: `historyId` changes whenever the thread does. */
export type ListedGmailThread = { id: string; historyId?: string }

/** Thread summaries keyed by account and thread, valid while the thread's `historyId` is unchanged. */
export type ThreadSummaryCache = Map<
  string,
  { historyId: string; summary: EmailThreadSummary; inInbox: boolean }
>

export const threadSummaryCache: ThreadSummaryCache = new Map()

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
