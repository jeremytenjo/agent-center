import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  BellIcon,
  CheckCheckIcon,
  CircleAlertIcon,
  InboxIcon,
  Undo2Icon,
} from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import useSWR from 'swr'

import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import { cn } from '../../lib/utils'
import { apiGet, apiPost } from '../../utils/api'
import { formatNotificationBody } from './utils/formatNotificationBody/formatNotificationBody'

export type NotificationScopeView =
  | { kind: 'global' }
  | { kind: 'feature'; featureId: string }
  | { kind: 'agent'; featureId: string; agentId: string }

export type NotificationItem = {
  id: string
  kind: 'agent-activity' | 'merge-review'
  featureId: string
  agentId?: string
  title: string
  body?: string
  dedupeKey: string
  createdAt: string
  archivedAt?: string
  reviewId?: string
}

type NotificationListResponse = {
  scope: NotificationScopeView
  notifications: NotificationItem[]
  unreadCount: number
  archivedCount: number
}

const notificationsPath = (props: {
  scope: NotificationScopeView
  includeArchived: boolean
}): string => {
  const query = new URLSearchParams()
  query.set('scope', props.scope.kind)
  if (props.scope.kind !== 'global') query.set('featureId', props.scope.featureId)
  if (props.scope.kind === 'agent') query.set('agentId', props.scope.agentId)
  if (props.includeArchived) query.set('includeArchived', '1')
  return `/api/notifications?${query.toString()}`
}

const scopeLabel = (props: { scope: NotificationScopeView }): string => {
  if (props.scope.kind === 'global') return 'All agents'
  if (props.scope.kind === 'feature') return 'This feature'
  return 'This agent'
}

const formatRelative = (props: { iso: string }): string => {
  const time = Date.parse(props.iso)
  if (!Number.isFinite(time)) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return 'Just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86_400)}d ago`
}

export function NotificationPopover(props: {
  scope: NotificationScopeView
  onOpen: (notification: NotificationItem) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // Callers pass a fresh scope object per render; derive the scope from
  // primitive fields so the sync effect does not loop on identity changes.
  const kind = props.scope.kind
  const featureId = props.scope.kind === 'global' ? '' : props.scope.featureId
  const agentId = props.scope.kind === 'agent' ? props.scope.agentId : ''
  const scope = useMemo<NotificationScopeView>(
    () =>
      kind === 'global'
        ? { kind: 'global' }
        : kind === 'feature'
          ? { kind: 'feature', featureId }
          : { kind: 'agent', featureId, agentId },
    [kind, featureId, agentId],
  )
  const path = notificationsPath({ scope, includeArchived: showArchived })
  const { data, error, mutate } = useSWR<NotificationListResponse>(
    path,
    (requestPath: string) => apiGet<NotificationListResponse>({ path: requestPath }),
    {
      refreshInterval: 30_000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )

  const sync = useCallback(async (): Promise<void> => {
    try {
      await apiPost<NotificationListResponse>({
        path: '/api/notifications/sync',
        body: { scope, includeArchived: showArchived },
      })
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [mutate, scope, showArchived])

  useEffect(() => {
    void sync()
  }, [sync])

  useEffect(() => {
    if (!open) return
    void sync()
  }, [open, sync])

  useEffect(() => {
    const timer = window.setInterval(() => {
      void sync()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [sync])

  const archive = async (next: { ids?: string[]; archived: boolean }): Promise<void> => {
    setBusy(next.ids?.[0] ?? 'all')
    try {
      await apiPost<NotificationListResponse>({
        path: '/api/notifications/archive',
        body: {
          action: next.archived ? 'archive' : 'restore',
          ...(next.ids ? { ids: next.ids } : {}),
          scope,
          includeArchived: showArchived,
        },
      })
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  const notifications = data?.notifications ?? []
  const unread = data?.unreadCount ?? 0

  return (
    <span className={cn('inline-flex', props.className)}>
      <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
        <PopoverPrimitive.Trigger asChild>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            className='relative'
            aria-label={
              unread > 0 ? `Open notifications, ${unread} unread` : 'Open notifications'
            }
            aria-haspopup='dialog'
            title='Notifications'
          >
            <BellIcon aria-hidden='true' />
            {unread > 0 ? (
              <span
                aria-hidden='true'
                className='pointer-events-none absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-primary-foreground'
              >
                {unread > 9 ? '9+' : unread}
              </span>
            ) : null}
          </Button>
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Anchor asChild>
          <span
            aria-hidden='true'
            className='pointer-events-none absolute inset-x-0 top-full h-0'
          />
        </PopoverPrimitive.Anchor>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align='center'
            sideOffset={6}
            aria-label='Notifications'
            className='z-50 flex w-[min(360px,var(--radix-popover-trigger-width),calc(100vw-2rem))] flex-col rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none'
          >
            <div className='flex flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1.5'>
              <div
                role='group'
                aria-label='Notification view'
                className='flex items-center gap-0.5'
              >
                <Button
                  type='button'
                  size='sm'
                  variant={showArchived ? 'ghost' : 'secondary'}
                  aria-pressed={!showArchived}
                  className='h-7 gap-1 px-2 text-[11px]'
                  onClick={() => setShowArchived(false)}
                >
                  <InboxIcon aria-hidden='true' className='size-3' />
                  Inbox<span className='tabular-nums'>{unread}</span>
                </Button>
                <Button
                  type='button'
                  size='sm'
                  variant={showArchived ? 'secondary' : 'ghost'}
                  aria-pressed={showArchived}
                  className='h-7 gap-1 px-2 text-[11px]'
                  onClick={() => setShowArchived(true)}
                >
                  <ArchiveIcon aria-hidden='true' className='size-3' />
                  Archived
                </Button>
              </div>
              {!showArchived && unread > 0 ? (
                <Button
                  type='button'
                  size='sm'
                  variant='ghost'
                  className='h-7 gap-1 px-2 text-[11px]'
                  disabled={busy !== null}
                  onClick={() => void archive({ archived: true })}
                >
                  <CheckCheckIcon aria-hidden='true' className='size-3' />
                  Archive all
                </Button>
              ) : null}
            </div>
            <ul
              aria-label={`${scopeLabel({ scope })} notifications`}
              aria-live='polite'
              className='flex max-h-80 list-none flex-col overflow-y-auto p-0'
            >
              {actionError ? (
                <p
                  role='alert'
                  className='m-2 flex items-start gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive'
                >
                  <CircleAlertIcon
                    aria-hidden='true'
                    className='mt-0.5 size-3 shrink-0'
                  />
                  {actionError}
                </p>
              ) : null}
              {!data && !error ? (
                <div
                  role='status'
                  aria-label='Loading notifications'
                  className='flex flex-col gap-2 p-3'
                >
                  <Skeleton className='h-10 w-full' />
                  <Skeleton className='h-10 w-full' />
                </div>
              ) : null}
              {error ? (
                <p role='alert' className='p-3 text-xs text-destructive'>
                  Notifications unavailable:{' '}
                  {error instanceof Error ? error.message : String(error)}
                </p>
              ) : null}
              {data && notifications.length === 0 ? (
                <p className='p-4 text-center text-xs text-muted-foreground'>
                  {showArchived
                    ? 'No archived notifications in this view.'
                    : 'No notifications in this view.'}
                </p>
              ) : null}
              {notifications.map((notification) => (
                <li
                  key={notification.id}
                  className='group flex items-stretch gap-1 border-b border-border/60 px-1 last:border-b-0'
                >
                  <button
                    type='button'
                    className='flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
                    onClick={() => {
                      props.onOpen(notification)
                      setOpen(false)
                    }}
                  >
                    <span className='flex min-w-0 items-center gap-1.5'>
                      <span
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          notification.kind === 'merge-review' ? 'bg-review' : 'bg-info',
                        )}
                        aria-hidden='true'
                      />
                      <span className='truncate text-xs font-medium'>
                        {notification.title}
                      </span>
                      <ArrowUpRightIcon
                        aria-hidden='true'
                        className='ml-auto size-3 shrink-0 text-muted-foreground/60'
                      />
                    </span>
                    {notification.body ? (
                      <span className='whitespace-pre-wrap break-words text-[11px] text-muted-foreground'>
                        {formatNotificationBody({ body: notification.body }).body}
                      </span>
                    ) : null}
                    <span className='flex items-center gap-1.5 text-[10px] text-muted-foreground'>
                      <span>
                        {notification.kind === 'merge-review'
                          ? 'Merge review'
                          : 'Agent activity'}
                      </span>
                      <span aria-hidden='true'>·</span>
                      <span>{formatRelative({ iso: notification.createdAt })}</span>
                    </span>
                  </button>
                  <button
                    type='button'
                    aria-label={
                      notification.archivedAt
                        ? `Restore ${notification.title}`
                        : `Archive ${notification.title}`
                    }
                    title={
                      notification.archivedAt
                        ? 'Restore notification'
                        : 'Archive notification'
                    }
                    className='my-1 self-center rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-50'
                    disabled={busy !== null}
                    onClick={() =>
                      void archive({
                        ids: [notification.id],
                        archived: !notification.archivedAt,
                      })
                    }
                  >
                    {notification.archivedAt ? (
                      <Undo2Icon aria-hidden='true' className='size-3.5' />
                    ) : (
                      <ArchiveIcon aria-hidden='true' className='size-3.5' />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </span>
  )
}
