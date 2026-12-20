import { type ReactNode, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { ChevronRight, Loader2Icon, X } from 'lucide-react'

import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { capitalizeName } from '../../../../lib/formatName'
import {
  type AgentTypeFilterOption,
  agentTypeFilterOptions,
  splitPinnedConversations,
} from '../../../../lib/sidebarConversations'
import { cn } from '../../../../lib/utils'
import type { AgentConversation, AgentType } from '../../../../schemas/agentType.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { PhoneConversationActions } from '../PhoneConversationActions/PhoneConversationActions'
import { phoneHref } from '../phoneRoute/phoneRoute'
import { useLongPress } from '../utils/useLongPress/useLongPress'
import {
  PhoneSettleToast,
  PhoneSwipeToSettleRow,
} from '../PhoneSwipeToSettle/PhoneSwipeToSettle'
import { formatRelativeTime, plainTextPreview } from '../utils/phoneFormat/phoneFormat'
import { preloadPhoneEndpoint, usePhoneEvents } from '../utils/phoneSwr/phoneSwr'

const activityTime = (conversation: AgentConversation): number =>
  Date.parse(conversation.lastActivityAt ?? conversation.updatedAt) || 0

/** A project's conversations, shared by the list and the header's type filter. */
function usePhoneConversationList(projectId: string) {
  const { connected } = usePhoneEvents({ scope: projectId })
  return useSWR(
    [projectId, '/api/agent-conversations'],
    ([, path]) => apiGet<{ conversations: AgentConversation[] }>({ path }),
    { refreshInterval: connected ? 0 : 4000, keepPreviousData: true },
  )
}

/**
 * The agent types among a project's active conversations, and the selected one.
 * A selection whose type has no active conversations left reads as no filter.
 */
export function usePhoneAgentTypeFilter(props: {
  projectId: string
  selected: string | null
}): { options: AgentTypeFilterOption[]; active: AgentTypeFilterOption | null } {
  const conversations = usePhoneConversationList(props.projectId)
  const options = agentTypeFilterOptions(
    (conversations.data?.conversations ?? [])
      .filter((conversation) => !conversation.archivedAt)
      .map((conversation) => ({
        typeId: conversation.typeId,
        typeName: capitalizeName(conversation.typeName),
      })),
  )
  return {
    options,
    active: options.find((option) => option.id === props.selected) ?? null,
  }
}

/**
 * A project's conversations, newest first, with pinned ones in their own
 * section, an optional agent type filter, swipe-to-settle and new-conversation
 * creation.
 */
export function PhoneConversations(props: {
  projectId: string
  creating: boolean
  onCloseCreate: () => void
  typeFilter: AgentTypeFilterOption | null
  onClearTypeFilter: () => void
}) {
  const conversations = usePhoneConversationList(props.projectId)
  const [recentSettled, setRecentSettled] = useState<{
    id: string
    title: string
  } | null>(null)
  const [undoing, setUndoing] = useState(false)
  const [settleError, setSettleError] = useState<string | null>(null)
  // The conversation whose long-press actions are open.
  const [actionsFor, setActionsFor] = useState<string | null>(null)
  const longPress = useLongPress({ onLongPress: setActionsFor })
  const toastTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    },
    [],
  )

  const active = (conversations.data?.conversations ?? []).filter(
    (conversation) => !conversation.archivedAt,
  )
  const visible = active
    .filter(
      (conversation) => !props.typeFilter || conversation.typeId === props.typeFilter.id,
    )
    .sort((a, b) => activityTime(b) - activityTime(a))
  const sections = splitPinnedConversations(visible, (conversation) =>
    Boolean(conversation.pinnedAt),
  )

  const settleConversation = async (id: string, title: string): Promise<void> => {
    setSettleError(null)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    setRecentSettled({ id, title })
    toastTimer.current = window.setTimeout(() => setRecentSettled(null), 5000)
    const archivedAt = new Date().toISOString()
    try {
      await conversations.mutate(
        async (current) => {
          await apiPost({
            path: `/api/agent-conversations/${encodeURIComponent(id)}/inbox`,
            body: { action: 'archive' },
          })
          return current
            ? {
                conversations: current.conversations.map((item) =>
                  item.id === id ? { ...item, archivedAt } : item,
                ),
              }
            : current
        },
        {
          optimisticData: (current) =>
            current
              ? {
                  conversations: current.conversations.map((item) =>
                    item.id === id ? { ...item, archivedAt } : item,
                  ),
                }
              : { conversations: [] },
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
    } catch (reason) {
      setRecentSettled(null)
      setSettleError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const setPinned = async (id: string, pinned: boolean): Promise<void> => {
    setSettleError(null)
    const pinnedAt = pinned ? new Date().toISOString() : undefined
    const apply = (current: { conversations: AgentConversation[] } | undefined) =>
      current
        ? {
            conversations: current.conversations.map((item) =>
              item.id === id ? { ...item, pinnedAt } : item,
            ),
          }
        : { conversations: [] }
    try {
      await conversations.mutate(
        async (current) => {
          await apiPost({
            path: `/api/agent-conversations/${encodeURIComponent(id)}/inbox`,
            body: { action: pinned ? 'pin' : 'unpin' },
          })
          return apply(current)
        },
        {
          optimisticData: apply,
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
    } catch (reason) {
      setSettleError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const undoSettle = async (): Promise<void> => {
    if (!recentSettled || undoing) return
    const target = recentSettled
    setUndoing(true)
    setSettleError(null)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    try {
      await conversations.mutate(
        async (current) => {
          await apiPost({
            path: `/api/agent-conversations/${encodeURIComponent(target.id)}/inbox`,
            body: { action: 'unarchive' },
          })
          return current
            ? {
                conversations: current.conversations.map((item) =>
                  item.id === target.id ? { ...item, archivedAt: undefined } : item,
                ),
              }
            : current
        },
        {
          optimisticData: (current) =>
            current
              ? {
                  conversations: current.conversations.map((item) =>
                    item.id === target.id ? { ...item, archivedAt: undefined } : item,
                  ),
                }
              : { conversations: [] },
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
      setRecentSettled(null)
    } catch (reason) {
      setSettleError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setUndoing(false)
    }
  }

  const renderRow = (conversation: AgentConversation) => {
    const title = conversation.title ?? conversation.typeName
    const last = conversation.messages[conversation.messages.length - 1]
    const preview = last
      ? plainTextPreview({ text: last.text }).text || conversation.typeName
      : conversation.typeName
    return (
      <PhoneSwipeToSettleRow
        key={conversation.id}
        id={conversation.id}
        label={title}
        onSettle={(id) => void settleConversation(id, title)}
      >
        <a
          href={phoneHref({
            name: 'conversation',
            projectId: props.projectId,
            conversationId: conversation.id,
          })}
          {...longPress.bind(conversation.id)}
          onPointerDown={(event) => {
            longPress.bind(conversation.id).onPointerDown(event)
            preloadPhoneEndpoint({
              scope: props.projectId,
              path: `/api/agent-conversations/${encodeURIComponent(conversation.id)}`,
            })
          }}
          className='flex min-h-[4.5rem] touch-manipulation select-none [-webkit-touch-callout:none] flex-col justify-center gap-1 rounded-xl border bg-card px-4 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          <span className='flex items-center gap-2'>
            {conversation.workingSince ? (
              <span
                aria-label='Working'
                className='size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse'
              />
            ) : conversation.unread ? (
              <span
                aria-label='Unread'
                className='size-2 shrink-0 rounded-full bg-info'
              />
            ) : null}
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-[15px]',
                conversation.unread ? 'font-semibold' : 'font-medium',
              )}
            >
              {title}
            </span>
            <span className='shrink-0 text-xs text-muted-foreground'>
              {
                formatRelativeTime({
                  iso: conversation.lastActivityAt ?? conversation.updatedAt,
                }).label
              }
            </span>
          </span>
          <span className='truncate text-sm text-muted-foreground'>{preview}</span>
        </a>
      </PhoneSwipeToSettleRow>
    )
  }

  return (
    <>
      <main className='flex flex-col gap-2.5 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
        {props.creating ? (
          <NewConversation projectId={props.projectId} onCancel={props.onCloseCreate} />
        ) : null}
        {settleError ? (
          <div
            role='alert'
            className='flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-xs text-pretty text-destructive'
          >
            <span className='min-w-0 flex-1'>{settleError}</span>
            <button
              type='button'
              aria-label='Dismiss error'
              onClick={() => setSettleError(null)}
              className='-my-1 -mr-1 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-lg hover:bg-destructive/15'
            >
              <X className='size-3.5' />
            </button>
          </div>
        ) : null}
        {conversations.error ? (
          <ErrorState
            message={
              conversations.error instanceof Error
                ? conversations.error.message
                : String(conversations.error)
            }
            onRetry={() => void conversations.mutate()}
          />
        ) : !conversations.data ? (
          [0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className='flex min-h-[4.5rem] flex-col justify-center gap-2 rounded-xl border bg-card px-4 py-3'
            >
              <div className='flex items-center justify-between gap-2'>
                <Skeleton className='h-4 w-2/3' />
                <Skeleton className='h-3 w-12 shrink-0' />
              </div>
              <Skeleton className='h-3.5 w-4/5' />
            </div>
          ))
        ) : visible.length === 0 && props.typeFilter && active.length > 0 ? (
          <div className='flex flex-col items-center gap-3 p-8 text-center'>
            <p className='text-sm text-pretty text-muted-foreground'>
              No active {props.typeFilter.label} conversations.
            </p>
            <button
              type='button'
              onClick={props.onClearTypeFilter}
              className='min-h-10 touch-manipulation rounded-xl border bg-card px-4 text-sm font-medium transition-colors active:bg-muted'
            >
              Show all agents
            </button>
          </div>
        ) : visible.length === 0 && !props.creating ? (
          <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
            No conversations yet. Tap + to start one.
          </p>
        ) : (
          <>
            {sections.pinned.length > 0 ? (
              <PhoneConversationSection label='Pinned'>
                {sections.pinned.map(renderRow)}
              </PhoneConversationSection>
            ) : null}
            {sections.rest.length > 0 ? (
              <PhoneConversationSection
                label='Conversations'
                showHeading={sections.pinned.length > 0}
              >
                {sections.rest.map(renderRow)}
              </PhoneConversationSection>
            ) : null}
          </>
        )}
      </main>
      <PhoneConversationActions
        conversation={(() => {
          const target = active.find((item) => item.id === actionsFor)
          return target
            ? {
                id: target.id,
                title: target.title ?? target.typeName,
                pinned: Boolean(target.pinnedAt),
              }
            : null
        })()}
        onClose={() => setActionsFor(null)}
        onTogglePin={(id, pinned) => void setPinned(id, pinned)}
        onSettle={(id, title) => void settleConversation(id, title)}
      />
      <PhoneSettleToast
        settled={recentSettled}
        hasBottomTabs
        undoing={undoing}
        onUndo={() => void undoSettle()}
      />
    </>
  )
}

/** A labelled list of conversation rows; the heading is optional. */
function PhoneConversationSection(props: {
  label: string
  showHeading?: boolean
  children: ReactNode
}) {
  return (
    <section className='flex flex-col gap-2'>
      {props.showHeading === false ? null : (
        <h2 className='px-1 text-xs font-medium text-muted-foreground'>{props.label}</h2>
      )}
      <ul
        role='list'
        aria-label={props.label}
        className='phone-swipe-list flex flex-col gap-2.5'
      >
        {props.children}
      </ul>
    </section>
  )
}

/** Picks an agent type and creates the conversation; the first message is written in it. */
function NewConversation(props: { projectId: string; onCancel: () => void }) {
  const types = useSWR([props.projectId, '/api/agent-types'], ([, path]) =>
    apiGet<{ types: AgentType[] }>({ path }),
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const startable = (types.data?.types ?? []).filter(
    (type) => !type.archivedAt && type.id !== 'feature-agent' && !type.requiresFeature,
  )

  const start = async (typeId: string): Promise<void> => {
    setBusy(typeId)
    setError(null)
    try {
      const { conversation } = await apiPost<{ conversation: AgentConversation }>({
        path: '/api/agent-conversations',
        body: { typeId },
      })
      window.location.hash = phoneHref({
        name: 'conversation',
        projectId: props.projectId,
        conversationId: conversation.id,
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(null)
    }
  }

  return (
    <section
      aria-label='New conversation'
      className='flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-sm'
    >
      <div className='flex items-center justify-between px-1'>
        <h2 className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
          Start a conversation
        </h2>
        <button
          type='button'
          onClick={props.onCancel}
          className='min-h-8 touch-manipulation rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors active:bg-muted active:text-foreground'
        >
          Cancel
        </button>
      </div>
      {!types.data && !types.error ? (
        <div className='flex flex-col gap-1.5'>
          {[0, 1].map((index) => (
            <div
              key={index}
              className='flex min-h-12 items-center justify-between gap-3 rounded-xl bg-secondary/70 px-3.5 py-2.5'
            >
              <Skeleton className='h-4 w-36' />
              <Skeleton className='size-4 shrink-0 rounded-sm opacity-50' />
            </div>
          ))}
        </div>
      ) : (
        <div className='flex flex-col gap-1.5'>
          {startable.map((type) => {
            const isStarting = busy === type.id
            return (
              <button
                key={type.id}
                type='button'
                disabled={busy !== null}
                onClick={() => void start(type.id)}
                className='flex min-h-12 touch-manipulation items-center gap-3 rounded-xl bg-secondary/70 px-3.5 py-2.5 text-left transition-colors active:bg-secondary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              >
                <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                  <span className='truncate text-sm font-medium'>
                    {isStarting ? 'Starting…' : type.name}
                  </span>
                </span>
                {isStarting ? (
                  <Loader2Icon className='size-4 shrink-0 text-muted-foreground motion-safe:animate-spin' />
                ) : (
                  <ChevronRight
                    aria-hidden='true'
                    className='size-4 shrink-0 text-muted-foreground'
                  />
                )}
              </button>
            )
          })}
        </div>
      )}
      {error || types.error ? (
        <p
          role='alert'
          className='rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
        >
          {error ?? String(types.error)}
        </p>
      ) : null}
    </section>
  )
}
