import { useCallback, useEffect, useRef, useState } from 'react'

import type {
  EmailMessage,
  EmailReplyMode,
  EmailReplyTarget,
  EmailThreadSummary,
} from '../../../../schemas/email.schema'
import {
  errorMessage,
  notifyEmailChanged,
  useEmailResource,
  useEmailShell,
} from '../emailData/emailData'
import {
  recordSettledThread,
  threadTitle,
  type EmailInbox,
  type EmailLabelChange,
} from '../useEmailInbox/useEmailInbox'
import {
  archiveThread,
  emailThreadPath,
  modifyThreadLabels,
  openThreadConversation,
  replyToThread,
  trashThread,
  type EmailThreadResponse,
} from '../utils/emailApi/emailApi'
import { encodeEmailAttachments } from '../utils/emailAttachments/emailAttachments'

const summaryOf = (props: {
  threadId: string
  messages: EmailMessage[]
}): EmailThreadSummary | null => {
  const latest = props.messages.at(-1)
  if (!latest) return null
  const labelIds = [...new Set(props.messages.flatMap((message) => message.labelIds))]
  return {
    id: props.threadId,
    subject: latest.subject,
    snippet: latest.snippet,
    from: latest.from,
    to: latest.to,
    date: latest.date,
    messageCount: props.messages.length,
    unread: labelIds.includes('UNREAD'),
    starred: labelIds.includes('STARRED'),
    labelIds,
  }
}

/** The thread with a label change applied to every message, for an optimistic update. */
function applyLabelChange(props: {
  current?: EmailThreadResponse
  change: EmailLabelChange
}): EmailThreadResponse | undefined {
  const { current, change } = props
  return (
    current && {
      ...current,
      messages: current.messages.map((message) => {
        let labelIds = message.labelIds
        for (const [label, on] of [
          ['UNREAD', change.unread],
          ['STARRED', change.starred],
        ] as const) {
          if (on === undefined) continue
          labelIds = on
            ? labelIds.includes(label)
              ? labelIds
              : [...labelIds, label]
            : labelIds.filter((item) => item !== label)
        }
        return { ...message, labelIds }
      }),
    }
  )
}

/**
 * One email thread with every action the shells offer on it: read, reply,
 * star, mark unread, archive, trash, and open its agent conversation. Given
 * the inbox it was opened from, actions go through it, so the list, its undo
 * and the thread stay in step; without one (a thread opened by URL) they act
 * on the thread directly and tell the lists to refetch.
 */
export function useEmailThread(props: {
  accountId: string
  threadId: string
  /** The row it was opened from, when the shell has one. */
  summary?: EmailThreadSummary | null
  inbox?: EmailInbox
  /** Called once the thread left the folder (archived or trashed). */
  onRemoved?: () => void
}) {
  const shell = useEmailShell()
  const resource = useEmailResource<EmailThreadResponse>({
    path: emailThreadPath({ accountId: props.accountId, threadId: props.threadId }),
  })
  const messages = resource.data?.messages ?? []
  const summary =
    props.summary ?? summaryOf({ threadId: props.threadId, messages }) ?? null
  const [busy, setBusy] = useState<'archive' | 'trash' | 'conversation' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const changed = useCallback(() => notifyEmailChanged({ scope: shell.scope }), [shell])

  const setLabels = useCallback(
    async (change: EmailLabelChange): Promise<void> => {
      if (!summary) return
      setActionError(null)
      if (props.inbox) {
        if (change.starred !== undefined) await props.inbox.toggleStar(summary)
        else await props.inbox.toggleUnread(summary, change.unread)
        return
      }
      const apply = (current?: EmailThreadResponse) =>
        applyLabelChange({ current, change })
      try {
        await resource.mutate(
          async (current) => {
            await modifyThreadLabels({
              accountId: props.accountId,
              threadId: props.threadId,
              ...change,
            })
            return apply(current)
          },
          {
            optimisticData: (current) => apply(current) ?? { messages: [] },
            rollbackOnError: true,
            populateCache: true,
            revalidate: true,
          },
        )
        changed()
      } catch (reason) {
        setActionError(errorMessage(reason))
      }
    },
    [changed, props.accountId, props.inbox, props.threadId, resource, summary],
  )

  // Opening an unread thread reads it, once per thread.
  const markedRead = useRef<string | null>(null)
  useEffect(() => {
    if (!summary?.unread || markedRead.current === props.threadId) return
    markedRead.current = props.threadId
    void setLabels({ unread: false })
  }, [props.threadId, setLabels, summary?.unread])

  const remove = async (action: 'archive' | 'trash'): Promise<void> => {
    if (!summary || busy) return
    setActionError(null)
    if (props.inbox) {
      props.onRemoved?.()
      await (action === 'archive'
        ? props.inbox.archive(summary)
        : props.inbox.trash(summary))
      return
    }
    setBusy(action)
    try {
      const request = { accountId: props.accountId, threadId: props.threadId }
      await (action === 'archive' ? archiveThread(request) : trashThread(request))
      recordSettledThread({
        scope: shell.scope,
        settled: { ...request, id: props.threadId, title: threadTitle(summary), action },
      })
      changed()
      props.onRemoved?.()
    } catch (reason) {
      setActionError(errorMessage(reason))
    } finally {
      setBusy(null)
    }
  }

  const reply = async (
    body: string,
    files: File[],
    mode: EmailReplyMode,
    reviewedTarget: EmailReplyTarget,
  ): Promise<void> => {
    const encoded = files.length
      ? (await encodeEmailAttachments({ files })).attachments
      : undefined
    try {
      await replyToThread({
        accountId: props.accountId,
        threadId: props.threadId,
        body,
        replyAll: mode === 'reply-all',
        reviewedTarget,
        ...(encoded?.length ? { attachments: encoded } : {}),
      })
    } finally {
      void resource.mutate().catch(() => undefined)
    }
    changed()
  }

  const openConversation = shell.openConversation
    ? async (): Promise<void> => {
        if (busy) return
        setBusy('conversation')
        setActionError(null)
        try {
          const { conversationId } = await openThreadConversation({
            accountId: props.accountId,
            threadId: props.threadId,
            ...(summary?.subject ? { subject: summary.subject } : {}),
          })
          shell.openConversation?.({
            accountId: props.accountId,
            threadId: props.threadId,
            conversationId,
          })
        } catch (reason) {
          setActionError(errorMessage(reason))
        } finally {
          setBusy(null)
        }
      }
    : undefined

  return {
    resource,
    messages,
    summary,
    loading: !resource.data && !resource.error,
    error: resource.error ? errorMessage(resource.error) : null,
    busy,
    actionError: actionError ?? props.inbox?.actionError ?? null,
    clearActionError: () => {
      setActionError(null)
      props.inbox?.clearActionError()
    },
    reply,
    toggleStar: () => setLabels({ starred: !summary?.starred }),
    toggleUnread: () => setLabels({ unread: !summary?.unread }),
    archive: () => remove('archive'),
    trash: () => remove('trash'),
    openConversation,
  }
}

export type EmailThread = ReturnType<typeof useEmailThread>
