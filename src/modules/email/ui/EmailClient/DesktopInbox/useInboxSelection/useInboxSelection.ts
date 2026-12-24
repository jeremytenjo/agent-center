import { useCallback, useEffect, useMemo, useState } from 'react'

import type {
  EmailFolder,
  EmailThreadSummary,
} from '../../../../../../schemas/email.schema'
import { splitPinnedConversations } from '../../../../../conversations/lib/sidebarConversations/sidebarConversations'
import { useEmailInbox } from '../../../useEmailInbox/useEmailInbox'
import { useInboxShortcuts } from '../useInboxShortcuts/useInboxShortcuts'

/**
 * The folder listed and the thread open in it, with keyboard navigation
 * between threads and the next thread to show when one is settled.
 */
export function useInboxSelection(props: {
  accountId: string
  initialThreadId?: string
  onThreadChange?: (threadId: string | null) => void
  onCompose: () => void
  phone: boolean
}) {
  const [folder, setFolder] = useState<EmailFolder>('inbox')
  const [selectedId, setSelectedId] = useState<string | null>(
    props.initialThreadId ?? null,
  )
  // A thread opened from search or the agent may not be in the folder listed.
  const [opened, setOpened] = useState<EmailThreadSummary | null>(null)
  const inbox = useEmailInbox({ accountId: props.accountId, folder })
  useEffect(() => {
    if (props.initialThreadId || props.onThreadChange)
      setSelectedId(props.initialThreadId ?? null)
  }, [props.initialThreadId])

  const threads = useMemo(() => {
    const { pinned, rest } = splitPinnedConversations(
      inbox.threads,
      (thread) => thread.starred,
    )
    return [...pinned, ...rest]
  }, [inbox.threads])
  const summary = useMemo(
    () =>
      threads.find((thread) => thread.id === selectedId) ??
      (opened?.id === selectedId ? opened : null),
    [threads, selectedId, opened],
  )

  const selectThread = (threadId: string | null): void => {
    setSelectedId(threadId)
    props.onThreadChange?.(threadId)
  }
  const open = useCallback(
    (thread: EmailThreadSummary) => {
      setOpened(thread)
      selectThread(thread.id)
    },
    [props.onThreadChange],
  )

  const changeFolder = (next: EmailFolder): void => {
    setFolder(next)
    selectThread(null)
  }

  /** On a phone the thread fills the screen, so settling it returns to the list. */
  const nextAfter = (id: string): string | null => {
    if (props.phone) return null
    const index = threads.findIndex((item) => item.id === id)
    if (index < 0) return null
    return (threads[index + 1] ?? threads[index - 1])?.id ?? null
  }

  const removeAndAdvance = (thread: EmailThreadSummary, action: 'archive' | 'trash') => {
    if (selectedId === thread.id) selectThread(nextAfter(thread.id))
    void (action === 'archive' ? inbox.archive(thread) : inbox.trash(thread))
  }

  useInboxShortcuts(
    useCallback(
      (event: KeyboardEvent) => {
        if (event.key === 'c') {
          event.preventDefault()
          props.onCompose()
          return
        }
        const down = event.key === 'j' || event.key === 'ArrowDown'
        const up = event.key === 'k' || event.key === 'ArrowUp'
        if ((!down && !up) || !threads.length) return
        event.preventDefault()
        const index = threads.findIndex((item) => item.id === selectedId)
        const next = down
          ? threads[Math.min(index + 1, threads.length - 1)]
          : threads[Math.max(index - 1, 0)]
        if (next) open(next)
      },
      [threads, selectedId, open, props],
    ),
  )

  return {
    folder,
    changeFolder,
    inbox,
    selectedId,
    summary,
    selectThread,
    open,
    nextAfter,
    removeAndAdvance,
  }
}
