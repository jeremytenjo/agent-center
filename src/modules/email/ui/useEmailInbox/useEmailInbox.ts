import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { unstable_serialize, useSWRConfig } from 'swr'
import useSWRInfinite from 'swr/infinite'

import type { EmailFolder, EmailThreadSummary } from '../../../../schemas/email.schema'
import {
  emailKey,
  errorMessage,
  fetchEmail,
  useEmailChanged,
  useEmailShell,
} from '../emailData/emailData'
import {
  archiveThread,
  emailThreadPath,
  emailThreadsPath,
  formatSenderName,
  modifyThreadLabels,
  trashThread,
  unarchiveThread,
  untrashThread,
  type EmailThreadResponse,
  type EmailThreadsResponse,
} from '../utils/emailApi/emailApi'

export type EmailSettleAction = 'archive' | 'trash'

/** A thread the person just archived or trashed, offered back for a few seconds. */
export type SettledEmailThread = {
  id: string
  title: string
  accountId: string
  action: EmailSettleAction
}

export const SETTLE_VERB: Record<EmailSettleAction, string> = {
  archive: 'Archived',
  trash: 'Moved to Trash',
}

const UNDO_MS = 5000

const recentlySettled = new Map<string, SettledEmailThread & { at: number }>()

/**
 * Offers a thread settled outside the list (from its own page) back to the
 * shell's next inbox, so leaving the thread still shows Undo.
 */
export function recordSettledThread(props: {
  scope: string
  settled: SettledEmailThread
}): void {
  recentlySettled.set(props.scope, { ...props.settled, at: Date.now() })
}

const takeRecentlySettled = (
  scope: string,
): { settled: SettledEmailThread; remaining: number } | null => {
  const entry = recentlySettled.get(scope)
  recentlySettled.delete(scope)
  if (!entry) return null
  const remaining = UNDO_MS - (Date.now() - entry.at)
  if (remaining <= 0) return null
  const { at: _at, ...settled } = entry
  return { settled, remaining }
}

export type EmailLabelChange = { unread?: boolean; starred?: boolean }

type Pages = EmailThreadsResponse[]

const patchPages = (
  pages: Pages | undefined,
  id: string,
  patch: (thread: EmailThreadSummary) => EmailThreadSummary | null,
): Pages | undefined =>
  pages?.map((page) => ({
    ...page,
    threads: page.threads.flatMap((thread) => {
      if (thread.id !== id) return [thread]
      const next = patch(thread)
      return next ? [next] : []
    }),
  }))

/** Patches several threads at once; `patch` returning null removes the thread. */
const patchMany = (
  pages: Pages | undefined,
  ids: ReadonlySet<string>,
  patch: (thread: EmailThreadSummary) => EmailThreadSummary | null,
): Pages | undefined =>
  pages?.map((page) => ({
    ...page,
    threads: page.threads.flatMap((thread) => {
      if (!ids.has(thread.id)) return [thread]
      const next = patch(thread)
      return next ? [next] : []
    }),
  }))

const withLabels = (labelIds: string[], change: EmailLabelChange): string[] => {
  let next = labelIds
  const toggle = (label: string, on: boolean | undefined): void => {
    if (on === undefined) return
    next = on
      ? next.includes(label)
        ? next
        : [...next, label]
      : next.filter((item) => item !== label)
  }
  toggle('UNREAD', change.unread)
  toggle('STARRED', change.starred)
  return next
}

/** A summary's title for notices: its subject, or its sender. */
export const threadTitle = (thread: EmailThreadSummary): string =>
  thread.subject || formatSenderName({ from: thread.from }).name

/** The folder's threads, page by page, deduplicated across pages. */
function useInboxPages(props: {
  accountId: string | null
  folder: EmailFolder
  scope: ReturnType<typeof useEmailShell>['scope']
}) {
  const { scope } = props
  const list = useSWRInfinite<EmailThreadsResponse>(
    (index, previous: EmailThreadsResponse | null) => {
      if (!props.accountId) return null
      if (index > 0 && !previous?.nextPageToken) return null
      return emailKey(
        scope,
        emailThreadsPath({
          accountId: props.accountId,
          folder: props.folder,
          ...(index > 0 && previous?.nextPageToken
            ? { pageToken: previous.nextPageToken }
            : {}),
        }),
      )
    },
    fetchEmail<EmailThreadsResponse>,
    { revalidateOnFocus: true, revalidateFirstPage: true },
  )
  useEmailChanged(() => {
    void list.mutate()
  })

  const pages = list.data ?? []
  const threads = useMemo(() => {
    const seen = new Set<string>()
    return pages.flatMap((page) =>
      page.threads.filter((thread) => {
        if (seen.has(thread.id)) return false
        seen.add(thread.id)
        return true
      }),
    )
  }, [pages])
  const hasMore = Boolean(pages.at(-1)?.nextPageToken)
  const loadingMore = list.isValidating && list.size > pages.length
  const { setSize } = list
  const loadMore = useCallback(() => {
    void setSize((size) => size + 1)
  }, [setSize])
  return { list, threads, hasMore, loadingMore, loadMore }
}

/**
 * One folder of one account, paged, with every action the email shells offer:
 * archive and trash with undo, read and star, applied optimistically and
 * rolled back when Gmail refuses.
 */
export function useEmailInbox(props: { accountId: string | null; folder: EmailFolder }) {
  const { scope } = useEmailShell()
  const { mutate: mutateKey, cache } = useSWRConfig()
  const { list, threads, hasMore, loadingMore, loadMore } = useInboxPages({
    accountId: props.accountId,
    folder: props.folder,
    scope,
  })

  const [carried] = useState(() => takeRecentlySettled(scope))
  const [settled, setSettled] = useState<SettledEmailThread | null>(
    carried?.settled ?? null,
  )
  const [undoing, setUndoing] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const undoTimer = useRef<number | null>(null)
  useEffect(() => {
    if (carried)
      undoTimer.current = window.setTimeout(() => setSettled(null), carried.remaining)
    return () => {
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
    }
  }, [carried])

  const optimistic = useCallback(
    async (
      id: string,
      patch: (thread: EmailThreadSummary) => EmailThreadSummary | null,
      request: () => Promise<void>,
    ): Promise<void> => {
      await list.mutate(
        async (current) => {
          await request()
          return patchPages(current, id, patch)
        },
        {
          optimisticData: (current) => patchPages(current, id, patch) ?? [],
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
    },
    [list],
  )

  const settle = useCallback(
    async (thread: EmailThreadSummary, action: EmailSettleAction): Promise<void> => {
      if (!props.accountId) return
      const accountId = props.accountId
      setActionError(null)
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
      setSettled({ id: thread.id, title: threadTitle(thread), accountId, action })
      undoTimer.current = window.setTimeout(() => setSettled(null), UNDO_MS)
      try {
        await optimistic(
          thread.id,
          () => null,
          () =>
            action === 'archive'
              ? archiveThread({ accountId, threadId: thread.id })
              : trashThread({ accountId, threadId: thread.id }),
        )
      } catch (reason) {
        setSettled(null)
        setActionError(errorMessage(reason))
      }
    },
    [optimistic, props.accountId],
  )

  const undo = useCallback(async (): Promise<void> => {
    if (!settled || undoing) return
    const target = settled
    setUndoing(true)
    setActionError(null)
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
    try {
      const request = { accountId: target.accountId, threadId: target.id }
      if (target.action === 'archive') await unarchiveThread(request)
      else await untrashThread(request)
      setSettled(null)
      await list.mutate()
    } catch (reason) {
      setActionError(errorMessage(reason))
    } finally {
      setUndoing(false)
    }
  }, [list, settled, undoing])

  const setLabels = useCallback(
    async (thread: EmailThreadSummary, change: EmailLabelChange): Promise<void> => {
      if (!props.accountId) return
      const accountId = props.accountId
      setActionError(null)
      const threadKey = emailKey(
        scope,
        emailThreadPath({ accountId, threadId: thread.id }),
      )
      // Patch an open thread only once it loaded: mutating a key mid-fetch
      // makes SWR drop that fetch's answer.
      const threadLoaded = cache.get(unstable_serialize(threadKey))?.data !== undefined
      if (threadLoaded)
        void mutateKey(
          threadKey,
          (current?: EmailThreadResponse) =>
            current && {
              ...current,
              messages: current.messages.map((message) => ({
                ...message,
                labelIds: withLabels(message.labelIds, change),
              })),
            },
          { revalidate: false },
        )
      try {
        await optimistic(
          thread.id,
          (current) => ({
            ...current,
            ...change,
            labelIds: withLabels(current.labelIds, change),
          }),
          () => modifyThreadLabels({ accountId, threadId: thread.id, ...change }),
        )
      } catch (reason) {
        if (threadLoaded) void mutateKey(threadKey)
        setActionError(errorMessage(reason))
      }
    },
    [cache, mutateKey, optimistic, props.accountId, scope],
  )

  const bulk = useBulkActions({ list, accountId: props.accountId, setActionError })

  return {
    list,
    threads,
    loading: !list.data && !list.error,
    error: list.error ? errorMessage(list.error) : null,
    hasMore,
    loadingMore,
    loadMore,
    refresh: () => list.mutate(),
    settled,
    undoing,
    actionError,
    clearActionError: () => setActionError(null),
    archive: (thread: EmailThreadSummary) => settle(thread, 'archive'),
    trash: (thread: EmailThreadSummary) => settle(thread, 'trash'),
    undo,
    toggleUnread: (thread: EmailThreadSummary, unread = !thread.unread) =>
      setLabels(thread, { unread }),
    toggleStar: (thread: EmailThreadSummary) =>
      setLabels(thread, { starred: !thread.starred }),
    ...bulk,
  }
}

/**
 * Archive, trash or mark several threads in one optimistic list update (the
 * phone's multi-select). Bulk changes offer no Undo; a refusal rolls back all.
 */
function useBulkActions(props: {
  list: ReturnType<typeof useInboxPages>['list']
  accountId: string | null
  setActionError: (message: string | null) => void
}) {
  const { list, accountId, setActionError } = props
  const apply = useCallback(
    async (
      threads: EmailThreadSummary[],
      patch: (thread: EmailThreadSummary) => EmailThreadSummary | null,
      request: (threadId: string, accountId: string) => Promise<void>,
    ): Promise<boolean> => {
      if (!accountId || threads.length === 0) return false
      setActionError(null)
      const ids = new Set(threads.map((thread) => thread.id))
      try {
        await list.mutate(
          async (current) => {
            await Promise.all(threads.map((thread) => request(thread.id, accountId)))
            return patchMany(current, ids, patch)
          },
          {
            optimisticData: (current) => patchMany(current, ids, patch) ?? [],
            rollbackOnError: true,
            populateCache: true,
            revalidate: true,
          },
        )
        return true
      } catch (reason) {
        setActionError(errorMessage(reason))
        return false
      }
    },
    [list, accountId, setActionError],
  )
  return {
    settleMany: (threads: EmailThreadSummary[], action: EmailSettleAction) =>
      apply(
        threads,
        () => null,
        (threadId, accountId) =>
          action === 'archive'
            ? archiveThread({ accountId, threadId })
            : trashThread({ accountId, threadId }),
      ),
    markManyUnread: (threads: EmailThreadSummary[], unread: boolean) =>
      apply(
        threads,
        (thread) => ({
          ...thread,
          unread,
          labelIds: withLabels(thread.labelIds, { unread }),
        }),
        (threadId, accountId) => modifyThreadLabels({ accountId, threadId, unread }),
      ),
  }
}

export type EmailInbox = ReturnType<typeof useEmailInbox>
