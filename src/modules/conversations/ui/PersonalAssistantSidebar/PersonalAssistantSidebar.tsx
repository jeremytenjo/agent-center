import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftIcon, PlusIcon } from 'lucide-react'
import useSWR from 'swr'

import { AgentConversationPane } from '../AgentConversationPane/AgentConversationPane'
import { AgentSidebarResizeHandle } from '../AgentSidebarResizeHandle/AgentSidebarResizeHandle'
import { ConversationRow } from '../ConversationRow/ConversationRow'
import { ConversationSearchInput } from '../ConversationSearchInput/ConversationSearchInput'
import { handleSearchNavigation } from '@agent-center/utils/navigation/searchNavigation/searchNavigation'
import { usePhoneShareImport } from '@agent-center/modules/phoneAccess/ui'
import { gatewayScope } from '@agent-center/utils/host/host/gatewayScope'
import {
  agentDraftKey,
  readAgentDraft,
  writeAgentDraft,
} from '../../lib/agentDrafts/agentDrafts'
import { saveDraftAttachments } from '../../lib/useDraftAttachments/useDraftAttachments'
import {
  postConversationInboxAction,
  type ConversationInboxAction,
} from '../../lib/conversationInboxAction/conversationInboxAction'
import { agentConversationTimestamp } from '../../lib/sidebarConversations/sidebarConversations'
import { useOptimisticSettle } from '../../lib/useOptimisticSettle/useOptimisticSettle'
import { applyOptimisticArchivedAt } from '../../lib/optimisticSettle/optimisticSettle'
import { NativeShareButton } from '@agent-center/components/ui/NativeShareButton/NativeShareButton'
import { PinnedConversationSections } from '../ConversationSection/ConversationSection'
import { DeleteConversationDialog } from '../DeleteConversationDialog/DeleteConversationDialog'
import { SettleConversationButton } from '../SettleConversationButton/SettleConversationButton'
import { SettleToast } from '@agent-center/pages/AgentCenterPage/SettleToast/SettleToast'
import {
  AgentTypeFilterMenu,
  SettledConversationList,
  type ConversationStatusFilter,
} from '@agent-center/pages/AgentCenterPage/AgentSidebar/AgentTypeFilter/AgentTypeFilter'
import { ConversationActionsMenu } from '@agent-center/pages/AgentCenterPage/AgentSidebar/ConversationActionsMenu/ConversationActionsMenu'
import { Button } from '@agent-center/components/ui/button'
import { cn } from 'cn'
import { phoneListColumn } from '@agent-center/components/PhoneLayout/phoneInsets'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '@agent-center/utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'
import type { ListedAgentConversation } from '@agent-center/pages/AgentCenterPage/agentCenterTypes'
import { useAgentSidebarWidth } from '@agent-center/pages/AgentCenterPage/useAgentSidebarWidth/useAgentSidebarWidth'
import { formatAgentRelative } from '@agent-center/pages/AgentCenterPage/utils/agentCenterFormat'
import { PERSONAL_ASSISTANT_TYPE_ID } from '@agent-center/schemas/agentType.schema'
import { apiDelete, apiGet, apiPost } from '@agent-center/utils/api/api/api'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'
import { usePhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'
import { isEmailConversationId } from '@agent-center/schemas/email.schema'

type SidebarResponse = {
  agentConversations?: {
    groups: { conversations: ListedAgentConversation[] }[]
  }
}

/**
 * Standardized Personal Assistant sidebar matching the project `Agents` rail:
 * `Agents` header with `+ New Agent`, search, `ConversationRow` cards, a
 * collapsible `Settled` drawer, resizable width, and `AgentConversationPane`.
 */
export function PersonalAssistantSidebar(props: {
  conversationId?: string
  onSelectConversation?: (conversationId: string) => void
  onClearConversation?: () => void
  emptyTitle?: string
  emptyBody?: string
  embedded?: boolean
}) {
  const phoneLayout = usePhoneLayout()
  const phonePersonal = Boolean(props.embedded && gatewayScope()?.kind === 'personal')
  const shared = usePhoneShareImport({ enabled: phonePersonal })
  const shareConversation = useRef<string | null>(null)
  const { sidebarWidth, startSidebarResize, resizeSidebarWithKeyboard } =
    useAgentSidebarWidth({ side: 'left' })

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
      .filter((conversation) => conversation.typeId === PERSONAL_ASSISTANT_TYPE_ID)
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

  const [selectedId, setSelectedId] = useState<string | null>(
    props.conversationId ?? null,
  )
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<ConversationStatusFilter>('active')
  const [creating, setCreating] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<ListedAgentConversation | null>(null)
  const canDelete = useHostCapability('conversations.delete')
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (props.conversationId) setSelectedId(props.conversationId)
  }, [props.conversationId])

  const query = search.trim().toLowerCase()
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
  const shownStatus: ConversationStatusFilter = hasSettled ? status : 'active'
  const selectedConversation =
    allConversations.find((item) => item.id === selectedId) ?? null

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
        setActionError(failure instanceof Error ? failure.message : String(failure))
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

  const backToList = (): void => {
    setSelectedId(null)
    props.onClearConversation?.()
  }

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
  const toggleSettled = (conversation: ListedAgentConversation, reopen = false): void => {
    if (conversation.archivedAt) {
      setSettleToast((toast) => (toast?.id === conversation.id ? null : toast))
      void inboxAction(conversation.id, 'unarchive')
      return
    }
    setSettleToast({
      id: conversation.id,
      title: conversation.title ?? 'Untitled conversation',
      reopen,
    })
    void inboxAction(conversation.id, 'archive')
  }
  const undoSettle = async (): Promise<void> => {
    if (!settleToast) return
    const { id, reopen } = settleToast
    setSettleToast(null)
    await inboxAction(id, 'unarchive')
    if (reopen) {
      setSelectedId(id)
      props.onSelectConversation?.(id)
    }
  }

  const openChat = (conversation: ListedAgentConversation): void => {
    setSelectedId(conversation.id)
    props.onSelectConversation?.(conversation.id)
    if (conversation.unread) void inboxAction(conversation.id, 'read')
  }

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
      await mutate()
      setSelectedId(conversationId)
      props.onSelectConversation?.(conversationId)
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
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
      if (selectedId === target.id) {
        setSelectedId(null)
        props.onClearConversation?.()
      }
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const renderRow = (conversation: ListedAgentConversation) => {
    const status = conversation.workingSince
      ? 'working'
      : conversation.lastError
        ? 'failed'
        : 'idle'
    return (
      <ConversationRow
        key={conversation.id}
        title={conversation.title ?? 'Untitled conversation'}
        status={status}
        timestamp={formatAgentRelative(agentConversationTimestamp(conversation))}
        detail={conversation.typeName}
        meta={conversation.archivedAt ? <span>Settled</span> : undefined}
        error={conversation.workingSince ? null : conversation.lastError}
        pinned={Boolean(conversation.pinnedAt)}
        unread={Boolean(conversation.unread)}
        waiting={Boolean(conversation.queuedCount)}
        settled={Boolean(conversation.archivedAt)}
        settling={settling.has(conversation.id)}
        onOpen={() => openChat(conversation)}
        onTogglePin={() =>
          void inboxAction(conversation.id, conversation.pinnedAt ? 'unpin' : 'pin')
        }
        onToggleSettled={
          // A conversation attached to an email stays with its thread; it is never settled.
          isEmailConversationId(conversation.id) && !conversation.archivedAt
            ? undefined
            : () => toggleSettled(conversation)
        }
        onDelete={canDelete ? () => setPendingDelete(conversation) : undefined}
      />
    )
  }

  const embedded = props.embedded === true
  const Container = embedded ? 'div' : 'aside'
  // On a phone the whole list column scrolls under the floating bars.
  const listScroll = phoneListColumn(embedded && phoneLayout && !selectedId)

  return (
    <Container
      onKeyDown={handleSearchNavigation}
      aria-label={embedded ? undefined : 'Agents'}
      style={embedded ? undefined : { width: `${sidebarWidth}px` }}
      data-phone-scroll-under={listScroll.column['data-phone-scroll-under']}
      className={cn(
        embedded
          ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-3 bg-background px-4 py-3'
          : 'relative flex h-full min-h-0 shrink-0 flex-col gap-3 border-r border-border/70 bg-background px-4 py-4',
        listScroll.column.className,
      )}
    >
      {selectedId ? (
        <>
          <div className='flex shrink-0 items-center justify-between gap-2'>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='-ml-2 min-w-0 flex-1 shrink justify-start gap-1.5 px-2 text-left'
              title='Back to agents'
              onClick={backToList}
            >
              <ArrowLeftIcon aria-hidden='true' className='size-4 shrink-0' />
              <span className='sr-only'>Back to agents: </span>
              <span className='truncate text-sm font-medium'>
                {selectedConversation?.title ?? 'Personal Assistant'}
              </span>
            </Button>
            <div className='flex shrink-0 items-center gap-1'>
              {typeof window !== 'undefined' ? (
                <NativeShareButton
                  appearance='outline'
                  label='Share conversation link'
                  data={{ url: window.location.href }}
                />
              ) : null}
              {selectedConversation && (
                <>
                  <ConversationActionsMenu
                    canRename={false}
                    canDelete={canDelete}
                    onRename={() => undefined}
                    onDelete={() => setPendingDelete(selectedConversation)}
                    pinned={Boolean(selectedConversation.pinnedAt)}
                    onTogglePin={() =>
                      void inboxAction(
                        selectedConversation.id,
                        selectedConversation.pinnedAt ? 'unpin' : 'pin',
                      )
                    }
                  />
                  {/* An email conversation can't be settled; one settled earlier can still be un-settled. */}
                  {(!isEmailConversationId(selectedConversation.id) ||
                    Boolean(selectedConversation.archivedAt)) && (
                    <SettleConversationButton
                      settled={Boolean(selectedConversation.archivedAt)}
                      settling={settling.has(selectedConversation.id)}
                      onClick={() => {
                        // Settling returns to the list, as it does in the project rail.
                        const leave = !selectedConversation.archivedAt
                        if (leave) backToList()
                        toggleSettled(selectedConversation, leave)
                      }}
                    />
                  )}
                </>
              )}
            </div>
          </div>
          <div className='flex min-h-0 flex-1 flex-col'>
            <AgentConversationPane
              key={selectedId}
              conversationId={selectedId}
              scope='global'
              autoFocus
              onSettled={() => void mutate()}
            />
          </div>
        </>
      ) : (
        <>
          <div className='flex shrink-0 items-center justify-between gap-2'>
            <h2 className='text-base font-medium tracking-tight'>Agents</h2>
            <div className='flex shrink-0 items-center gap-1'>
              <AgentTypeFilterMenu
                options={[]}
                active={null}
                onSelect={() => undefined}
                status={shownStatus}
                onStatusChange={setStatus}
                hasSettled={hasSettled}
              />
              <Button
                type='button'
                variant='outline'
                size='sm'
                className={cn(
                  'shrink-0 gap-1 px-2 text-xs',
                  embedded ? 'h-9 px-3' : 'h-7',
                )}
                onClick={() => void startNewChat()}
                disabled={creating}
              >
                <PlusIcon aria-hidden='true' className='size-3' />
                New Agent
              </Button>
            </div>
          </div>

          <ConversationSearchInput value={search} onChange={setSearch} />

          {shared.content || shared.error || shared.loading ? (
            <div className='flex flex-col gap-2 rounded-xl border bg-card p-3'>
              <h3 className='text-sm font-medium'>Shared content</h3>
              {shared.loading ? (
                <p className='text-xs text-muted-foreground'>Loading shared content…</p>
              ) : null}
              {shared.error ? (
                <p role='alert' className='text-xs text-destructive'>
                  {shared.error}
                </p>
              ) : null}
              {shared.content ? (
                <>
                  <p className='line-clamp-4 whitespace-pre-wrap text-xs text-muted-foreground'>
                    {shared.content.text}
                  </p>
                  {shared.content.files.map((file, index) => (
                    <p key={`${file.name}-${index}`} className='truncate text-xs'>
                      {file.name}
                    </p>
                  ))}
                </>
              ) : null}
              <div className='flex gap-2'>
                {shared.content ? (
                  <Button
                    size='sm'
                    disabled={creating}
                    onClick={() => void startNewChat()}
                  >
                    New agent with shared content
                  </Button>
                ) : null}
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={creating}
                  onClick={() => {
                    shareConversation.current = null
                    void shared
                      .dismiss()
                      .catch(() =>
                        setActionError('Unable to discard the shared content.'),
                      )
                  }}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ) : null}

          {actionError ? (
            <p role='alert' className='text-xs text-destructive'>
              {actionError}
            </p>
          ) : null}

          <div className={cn('flex flex-col gap-3 pr-0.5', listScroll.list)}>
            {shownStatus === 'settled' ? (
              <SettledConversationList
                filter={{
                  active: null,
                  settled: settledConversations,
                  selectStatus: setStatus,
                }}
                search={search.trim()}
                renderRow={renderRow}
              />
            ) : activeConversations.length === 0 ? (
              search ? (
                <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
                  <p className='text-sm text-muted-foreground'>
                    No conversations match “{search}”.
                  </p>
                  <Button variant='outline' size='sm' onClick={() => setSearch('')}>
                    Clear search
                  </Button>
                </div>
              ) : (
                <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
                  <p className='text-sm text-muted-foreground'>
                    {props.emptyTitle ?? 'No active conversations.'}
                  </p>
                  <p className='max-w-xs text-xs text-muted-foreground'>
                    {props.emptyBody ?? 'Start one with New Agent.'}
                  </p>
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => void startNewChat()}
                    disabled={creating}
                  >
                    <PlusIcon aria-hidden='true' />
                    New Agent
                  </Button>
                </div>
              )
            ) : (
              <PinnedConversationSections
                items={activeConversations}
                isPinned={(conversation) => Boolean(conversation.pinnedAt)}
                label='Conversations'
                renderItem={renderRow}
              />
            )}
          </div>
        </>
      )}

      {embedded ? null : (
        <AgentSidebarResizeHandle
          side='left'
          width={sidebarWidth}
          onPointerDown={startSidebarResize}
          onKeyDown={resizeSidebarWithKeyboard}
        />
      )}

      {settleToast ? (
        <SettleToast
          title={settleToast.title}
          onUndo={() => void undoSettle()}
          onDismiss={() => setSettleToast(null)}
        />
      ) : null}
      <DeleteConversationDialog
        open={pendingDelete !== null}
        title={pendingDelete?.title}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
    </Container>
  )
}
