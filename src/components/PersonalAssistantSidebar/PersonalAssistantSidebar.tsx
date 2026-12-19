import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  LoaderIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react'
import useSWR from 'swr'

import { AgentConversationPane } from '../AgentConversationPane/AgentConversationPane'
import { ConversationRow } from '../ConversationRow/ConversationRow'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { cn } from '../../lib/utils'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../lib/apiEvents/subscribeApiEvents/subscribeApiEvents'
import { agentConversationTimestamp } from '../../lib/sidebarConversations'
import type { ListedAgentConversation } from '../../pages/AgentCenterPage/agentCenterTypes'
import { useAgentSidebarWidth } from '../../pages/AgentCenterPage/useAgentSidebarWidth/useAgentSidebarWidth'
import { formatAgentRelative } from '../../pages/AgentCenterPage/utils/agentCenterFormat'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../schemas/agentType.schema'
import { useOptimisticSettle } from '../../hooks/useOptimisticSettle/useOptimisticSettle'
import { apiDelete, apiGet, apiPost } from '../../utils/api'
import { applyOptimisticArchivedAt } from '../../utils/optimisticSettle/optimisticSettle'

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
  const [showSettled, setShowSettled] = useState(false)
  const [creating, setCreating] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<ListedAgentConversation | null>(null)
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
  const selectedConversation =
    allConversations.find((item) => item.id === selectedId) ?? null

  const inboxAction = async (
    conversationId: string,
    action: 'read' | 'unread' | 'pin' | 'unpin' | 'archive' | 'unarchive',
  ): Promise<void> => {
    setActionError(null)
    const send = async (): Promise<{ ok: boolean }> => {
      try {
        await apiPost({
          path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/inbox?scope=global`,
          body: { action },
        })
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

  const openChat = (conversation: ListedAgentConversation): void => {
    setSelectedId(conversation.id)
    props.onSelectConversation?.(conversation.id)
    if (conversation.unread) void inboxAction(conversation.id, 'read')
  }

  const startNewChat = async (): Promise<void> => {
    setCreating(true)
    setActionError(null)
    try {
      const { conversation } = await apiPost<{ conversation: { id: string } }>({
        path: '/api/agent-conversations?scope=global',
        body: { typeId: PERSONAL_ASSISTANT_TYPE_ID },
      })
      await mutate()
      setSelectedId(conversation.id)
      props.onSelectConversation?.(conversation.id)
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreating(false)
    }
  }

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
        settled={Boolean(conversation.archivedAt)}
        settling={settling.has(conversation.id)}
        onOpen={() => openChat(conversation)}
        onTogglePin={() =>
          void inboxAction(conversation.id, conversation.pinnedAt ? 'unpin' : 'pin')
        }
        onToggleSettled={() =>
          void inboxAction(
            conversation.id,
            conversation.archivedAt ? 'unarchive' : 'archive',
          )
        }
        onDelete={() => setPendingDelete(conversation)}
      />
    )
  }

  const embedded = props.embedded === true
  const Container = embedded ? 'div' : 'aside'

  return (
    <Container
      aria-label={embedded ? undefined : 'Agents'}
      style={embedded ? undefined : { width: `${sidebarWidth}px` }}
      className={
        embedded
          ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-3 bg-background px-4 py-3'
          : 'relative flex h-full min-h-0 shrink-0 flex-col gap-3 border-r border-border/70 bg-background px-4 py-4'
      }
    >
      {selectedId ? (
        <>
          <div className='flex shrink-0 items-center justify-between gap-2'>
            <div className='flex min-w-0 items-center gap-1.5'>
              <Button
                type='button'
                variant='ghost'
                size='icon-sm'
                aria-label='Back to agents'
                title='Back to agents'
                onClick={() => {
                  setSelectedId(null)
                  props.onClearConversation?.()
                }}
              >
                <ArrowLeftIcon />
              </Button>
              <span className='truncate text-sm font-medium'>
                {selectedConversation?.title ?? 'Personal Assistant'}
              </span>
            </div>
            <div className='flex shrink-0 items-center gap-1'>
              {selectedConversation && (
                <>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon-sm'
                    aria-label={
                      selectedConversation.archivedAt
                        ? 'Un-settle conversation'
                        : 'Settle conversation'
                    }
                    title={
                      selectedConversation.archivedAt
                        ? 'Un-settle conversation'
                        : 'Settle conversation'
                    }
                    disabled={settling.has(selectedConversation.id)}
                    onClick={() =>
                      void inboxAction(
                        selectedConversation.id,
                        selectedConversation.archivedAt ? 'unarchive' : 'archive',
                      )
                    }
                  >
                    {settling.has(selectedConversation.id) ? (
                      <LoaderIcon className='motion-safe:animate-spin' />
                    ) : selectedConversation.archivedAt ? (
                      <Undo2Icon />
                    ) : (
                      <CheckIcon />
                    )}
                  </Button>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon-sm'
                    aria-label='Delete conversation'
                    title='Delete conversation'
                    onClick={() => setPendingDelete(selectedConversation)}
                  >
                    <Trash2Icon />
                  </Button>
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
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() => void startNewChat()}
              disabled={creating}
            >
              <PlusIcon aria-hidden='true' />
              New Agent
            </Button>
          </div>

          <div className='relative shrink-0'>
            <SearchIcon
              aria-hidden='true'
              className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
            />
            <Input
              type='search'
              aria-label='Search conversations'
              placeholder='Search conversations…'
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className='h-8 bg-muted/40 pl-8 text-xs'
            />
          </div>

          {actionError ? (
            <p role='alert' className='text-xs text-destructive'>
              {actionError}
            </p>
          ) : null}

          <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5'>
            {activeConversations.length === 0 ? (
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
              <ul aria-label='Conversations' className='flex flex-col gap-1.5'>
                {activeConversations.map(renderRow)}
              </ul>
            )}
          </div>

          {settledConversations.length > 0 ? (
            <div className='flex shrink-0 flex-col gap-1 border-t border-border/60 pt-2'>
              <button
                type='button'
                onClick={() => setShowSettled((open) => !open)}
                aria-expanded={showSettled}
                className='flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/50'
              >
                <span className='font-medium'>Settled</span>
                <span className='ml-auto tabular-nums'>
                  {settledConversations.length}
                </span>
                <ChevronRightIcon
                  aria-hidden='true'
                  className={cn(
                    'size-3.5 shrink-0 transition-transform',
                    showSettled && 'rotate-90',
                  )}
                />
              </button>
              {showSettled ? (
                <ul
                  aria-label='Settled conversations'
                  className='flex max-h-48 flex-col gap-1.5 overflow-y-auto'
                >
                  {settledConversations.map(renderRow)}
                </ul>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {embedded ? null : (
        <div
          role='separator'
          aria-orientation='vertical'
          aria-label='Resize the agent sidebar'
          aria-valuemin={300}
          aria-valuemax={
            typeof window === 'undefined' ? 640 : Math.min(640, window.innerWidth - 360)
          }
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          onPointerDown={startSidebarResize}
          onKeyDown={resizeSidebarWithKeyboard}
          title='Drag to resize, or drag all the way in to hide the agent sidebar'
          className='absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none'
        />
      )}

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {pendingDelete?.title ?? 'this conversation'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the conversation history from this machine.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Container>
  )
}
