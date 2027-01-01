import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { usePhoneShareImport } from '../../../../phoneAccess/ui/phoneShareImport/phoneShareImport'
import {
  agentDraftKey,
  readAgentDraft,
  writeAgentDraft,
} from '../../../lib/agentDrafts/agentDrafts'
import { saveDraftAttachments } from '../../../lib/useDraftAttachments/useDraftAttachments'
import {
  postConversationInboxAction,
  type ConversationInboxAction,
} from '../../../lib/conversationInboxAction/conversationInboxAction'
import { agentConversationTimestamp } from '../../../lib/sidebarConversations/sidebarConversations'
import { useOptimisticSettle } from '../../../lib/useOptimisticSettle/useOptimisticSettle'
import { applyOptimisticArchivedAt } from '../../../lib/optimisticSettle/optimisticSettle'
import { type ConversationStatusFilter } from '../../../../../pages/AgentCenterPage/AgentSidebar/AgentTypeFilter/AgentTypeFilter'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../../../../utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'
import type { ListedAgentConversation } from '../../../../../pages/AgentCenterPage/agentCenterTypes'
import {
  PERSONAL_ASSISTANT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
} from '../../../../../schemas/agentType.schema'
import { apiDelete, apiGet, apiPost } from '../../../../../utils/api/api/api'

type SidebarResponse = {
  agentConversations?: {
    groups: { conversations: ListedAgentConversation[] }[]
  }
}

const messageOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : String(failure)

/** The global Personal Assistant conversations, kept fresh, and the inbox actions on them. */
export function usePersonalAssistantConversations() {
  const { data, mutate } = useSWR<SidebarResponse>(
    '/api/agents/sidebar?scope=global',
    (path: string) => apiGet<SidebarResponse>({ path }),
    { refreshInterval: 60_000, revalidateOnFocus: true },
  )

  useEffect(() => {
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (
          event.type === 'agent-conversations-changed' ||
          event.type === API_EVENTS_RECONNECTED
        )
          void mutate()
      },
    })
    return () => subscription.unsubscribe()
  }, [mutate])

  const { pending: settling, run: runOptimisticSettle } = useOptimisticSettle()

  const allConversations = useMemo(() => {
    const groups = data?.agentConversations?.groups ?? []
    const base = groups
      .flatMap((group) => group.conversations)
      .filter(
        (conversation) =>
          conversation.typeId === PERSONAL_ASSISTANT_TYPE_ID ||
          conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID,
      )
    return applyOptimisticArchivedAt({
      items: base,
      pending: settling,
      keyOf: (conversation) => conversation.id,
    }).items.sort((a, b) => {
      if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1
      return (
        new Date(agentConversationTimestamp(b)).getTime() -
        new Date(agentConversationTimestamp(a)).getTime()
      )
    })
  }, [data, settling])
  const [actionError, setActionError] = useState<string | null>(null)

  const inboxAction = async (
    conversationId: string,
    action: ConversationInboxAction,
  ): Promise<void> => {
    setActionError(null)
    const send = async (): Promise<{ ok: boolean }> => {
      try {
        await postConversationInboxAction({ conversationId, action, scope: 'global' })
        await mutate()
        return { ok: true }
      } catch (failure) {
        setActionError(messageOf(failure))
        return { ok: false }
      }
    }
    if (action === 'archive' || action === 'unarchive') {
      await runOptimisticSettle({
        key: conversationId,
        settled: action === 'unarchive',
        request: send,
      })
      return
    }
    await send()
  }

  return { mutate, settling, allConversations, actionError, setActionError, inboxAction }
}

/** The conversations matching the search, split by settled state. */
export function filterAssistantConversations(props: {
  all: ListedAgentConversation[]
  search: string
  status: ConversationStatusFilter
}) {
  const allConversations = props.all
  const query = props.search.trim().toLowerCase()
  const matchesSearch = (conversation: ListedAgentConversation): boolean => {
    if (!query) return true
    return (
      (conversation.title ?? '').toLowerCase().includes(query) ||
      conversation.typeName.toLowerCase().includes(query)
    )
  }

  const activeConversations = allConversations.filter(
    (conversation) => !conversation.archivedAt && matchesSearch(conversation),
  )
  const settledConversations = allConversations.filter(
    (conversation) => Boolean(conversation.archivedAt) && matchesSearch(conversation),
  )
  const hasSettled = allConversations.some((conversation) =>
    Boolean(conversation.archivedAt),
  )
  const shownStatus: ConversationStatusFilter = hasSettled ? props.status : 'active'
  return { activeConversations, settledConversations, hasSettled, shownStatus }
}

/** Settling and un-settling, with the last settle offered back for a few seconds. */
export function useSettleToast(props: {
  inboxAction: (conversationId: string, action: ConversationInboxAction) => Promise<void>
  reopen: (conversationId: string) => void
}) {
  const { inboxAction } = props
  // The last settle, offered back for a few seconds as on the project rail.
  const [settleToast, setSettleToast] = useState<{
    id: string
    title: string
    reopen: boolean
  } | null>(null)
  useEffect(() => {
    if (!settleToast) return
    const timer = window.setTimeout(() => setSettleToast(null), 8000)
    return () => window.clearTimeout(timer)
  }, [settleToast])
  // A working conversation is settled only after the person confirms it.
  const [pendingSettle, setPendingSettle] = useState<{
    conversation: ListedAgentConversation
    leave?: () => void
  } | null>(null)
  const settle = (conversation: ListedAgentConversation, leave?: () => void): void => {
    leave?.()
    setSettleToast({
      id: conversation.id,
      title: conversation.title ?? 'Untitled conversation',
      reopen: Boolean(leave),
    })
    void inboxAction(conversation.id, 'archive')
  }
  /** `leave` closes the open chat when it settles; undo then opens it again. */
  const toggleSettled = (
    conversation: ListedAgentConversation,
    leave?: () => void,
  ): void => {
    if (conversation.archivedAt) {
      setSettleToast((toast) => (toast?.id === conversation.id ? null : toast))
      void inboxAction(conversation.id, 'unarchive')
      return
    }
    if (conversation.workingSince) setPendingSettle({ conversation, leave })
    else settle(conversation, leave)
  }
  const confirmSettle = (): void => {
    if (pendingSettle) settle(pendingSettle.conversation, pendingSettle.leave)
    setPendingSettle(null)
  }
  const undoSettle = async (): Promise<void> => {
    if (!settleToast) return
    const { id, reopen } = settleToast
    setSettleToast(null)
    await inboxAction(id, 'unarchive')
    if (reopen) props.reopen(id)
  }
  return {
    settleToast,
    setSettleToast,
    toggleSettled,
    undoSettle,
    pendingSettle,
    setPendingSettle,
    confirmSettle,
  }
}

/** Starting a conversation, seeded with content shared to the phone app when there is some. */
export function useNewAssistantChat(props: {
  phonePersonal: boolean
  shared: ReturnType<typeof usePhoneShareImport>
  refresh: () => Promise<unknown>
  setActionError: (error: string | null) => void
  onCreated: (conversationId: string) => void
}) {
  const { phonePersonal, shared, setActionError } = props
  const shareConversation = useRef<string | null>(null)
  const [creating, setCreating] = useState(false)
  const startNewChat = async (): Promise<void> => {
    if (creating || shared.loading) return
    setCreating(true)
    setActionError(null)
    try {
      const conversationId =
        shareConversation.current ??
        (
          await apiPost<{ conversation: { id: string } }>({
            path: '/api/agent-conversations?scope=global',
            body: { typeId: PERSONAL_ASSISTANT_TYPE_ID },
          })
        ).conversation.id
      if (shared.content) {
        shareConversation.current = conversationId
        writeAgentDraft('conversation', conversationId, shared.content.text)
        if (readAgentDraft('conversation', conversationId) !== shared.content.text)
          throw new Error('The shared text could not be saved to the draft.')
        await saveDraftAttachments({
          key: agentDraftKey('conversation', conversationId),
          files: shared.content.files,
        })
        await shared.dismiss()
        shareConversation.current = null
      }
      await props.refresh()
      props.onCreated(conversationId)
    } catch (failure) {
      setActionError(messageOf(failure))
    } finally {
      setCreating(false)
    }
  }

  useEffect(() => {
    if (!phonePersonal || creating || shared.loading) return
    const openShortcut = () => {
      const [path, query] = window.location.hash.split('?')
      const params = new URLSearchParams(query)
      if (path !== '#/personal-assistant' || params.get('new') !== '1') return
      params.delete('new')
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${path}${params.size ? `?${params}` : ''}`,
      )
      void startNewChat()
    }
    openShortcut()
    window.addEventListener('hashchange', openShortcut)
    return () => window.removeEventListener('hashchange', openShortcut)
  }, [phonePersonal, creating, shared.loading])
  const dismissShared = (): void => {
    shareConversation.current = null
    void shared
      .dismiss()
      .catch(() => setActionError('Unable to discard the shared content.'))
  }
  return { creating, startNewChat, dismissShared }
}

/** Deleting a conversation after confirmation, leaving it if it was open. */
export function useDeleteConversation(props: {
  selectedId: string | null
  onDeletedSelected: () => void
  refresh: () => Promise<unknown>
  setActionError: (error: string | null) => void
}) {
  const { selectedId, setActionError } = props
  const [pendingDelete, setPendingDelete] = useState<ListedAgentConversation | null>(null)
  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    setActionError(null)
    try {
      await apiDelete({
        path: `/api/agent-conversations/${encodeURIComponent(target.id)}?scope=global`,
        body: {},
      })
      if (selectedId === target.id) props.onDeletedSelected()
      await props.refresh()
    } catch (failure) {
      setActionError(messageOf(failure))
    }
  }
  return { pendingDelete, setPendingDelete, confirmDelete }
}
