import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  BellIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleAlertIcon,
  InboxIcon,
  MailIcon,
  MessageCircleMoreIcon,
  Undo2Icon,
} from 'lucide-react'
import * as PopoverPrimitive from '../../../components/ui/popover'
import useSWR from 'swr'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { Skeleton } from '../../../components/ui/skeleton'
import { SwipeActionRow } from '../../../components/ui/SwipeActionRow/SwipeActionRow'
import { cn } from 'cn'
import { apiGet, apiPost } from '../../../utils/api/api/api'
import { formatNotificationBody } from './utils/formatNotificationBody/formatNotificationBody'
import { desktopBridge } from '../../../utils/host/host/host'
import { gatewayScope } from '../../../utils/host/host/gatewayScope'

export type NotificationScopeView =
  | { kind: 'global' }
  | { kind: 'feature'; featureId: string }
  | { kind: 'agent'; featureId: string; agentId: string }

export type NotificationItem = {
  id: string
  kind:
    | 'agent-activity'
    | 'merge-review'
    | 'conversation-activity'
    | 'attention'
    | 'email'
  featureId: string
  agentId?: string
  conversationId?: string
  isPersonal?: boolean
  title: string
  body?: string
  dedupeKey: string
  createdAt: string
  archivedAt?: string
  readAt?: string
  reviewId?: string
  emailAccountId?: string
  emailThreadId?: string
  /** Set by the desktop host, whose inbox spans every registered project and email account. */
  projectName?: string
  projectPath?: string
  /** Behind the phone gateway, the page the notification opens. */
  url?: string
}

type NotificationListResponse = {
  notifications: NotificationItem[]
  unreadCount: number
  errors?: { projectName: string; message: string }[]
}

/** Where the bell reads its inbox: one project's API or the desktop host. */
type NotificationSource = {
  key: string
  list: (props: {
    includeArchived: boolean
    refresh: boolean
  }) => Promise<NotificationListResponse>
  archive: (props: { archived: boolean; items?: NotificationItem[] }) => Promise<void>
  /** Without `items`, every inbox entry in this view. */
  markRead: (props: { items?: NotificationItem[] }) => Promise<void>
  /** The host polls every project itself; a project view asks its server to sync. */
  syncInBackground: boolean
  subscribe?: (onChange: () => void) => () => void
}

const projectSource = (props: { scope: NotificationScopeView }): NotificationSource => ({
  key: `project:${notificationsPath({ scope: props.scope, includeArchived: false })}`,
  syncInBackground: true,
  list: ({ includeArchived, refresh }) =>
    refresh
      ? apiPost<NotificationListResponse>({
          path: '/api/notifications/sync',
          body: { scope: props.scope, includeArchived },
        })
      : apiGet<NotificationListResponse>({
          path: notificationsPath({ scope: props.scope, includeArchived }),
        }),
  archive: async ({ archived, items }) => {
    await apiPost<NotificationListResponse>({
      path: '/api/notifications/archive',
      body: {
        action: archived ? 'archive' : 'restore',
        ...(items ? { ids: items.map((item) => item.id) } : {}),
        scope: props.scope,
      },
    })
  },
  markRead: async ({ items }) => {
    await apiPost<NotificationListResponse>({
      path: '/api/notifications/read',
      body: {
        ...(items ? { ids: items.map((item) => item.id) } : {}),
        scope: props.scope,
      },
    })
  },
})

const hostItems = (props: {
  items?: NotificationItem[]
}): { items?: { projectPath: string; id: string }[] } =>
  props.items
    ? {
        items: props.items.flatMap((item) =>
          item.projectPath ? [{ projectPath: item.projectPath, id: item.id }] : [],
        ),
      }
    : {}

const desktopSource = (): NotificationSource | null => {
  const bridge = desktopBridge()
  if (
    !bridge?.listNotifications ||
    !bridge.archiveNotifications ||
    !bridge.markNotificationsRead
  )
    return null
  const list = bridge.listNotifications
  const archive = bridge.archiveNotifications
  const markRead = bridge.markNotificationsRead
  return {
    key: 'desktop:notifications',
    syncInBackground: false,
    list: (props) => list(props),
    archive: async ({ archived, items }) => {
      await archive({ archived, ...hostItems({ items }) })
    },
    markRead: async ({ items }) => {
      await markRead(hostItems({ items }))
    },
    ...(bridge.onNotificationsChanged
      ? { subscribe: bridge.onNotificationsChanged }
      : {}),
  }
}

type GatewayNotification = {
  id: string
  sourceId: string
  kind: NotificationItem['kind']
  title: string
  body?: string
  projectName: string
  url: string
  createdAt: string
  readAt?: string
  archivedAt?: string
}

const gatewayPost = async (path: string, body: unknown): Promise<void> => {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
}

const gatewayItems = (items?: NotificationItem[]) =>
  items
    ? {
        items: items.flatMap((item) =>
          item.projectPath ? [{ sourceId: item.projectPath, id: item.id }] : [],
        ),
      }
    : {}

/**
 * Behind the phone gateway the bell reads the desktop host's inbox, which spans
 * every project and email account, through the gateway; each item names the
 * page it opens. The gateway never shows a project's folder.
 */
const gatewaySource = (): NotificationSource => ({
  key: 'gateway:notifications',
  syncInBackground: false,
  list: async ({ includeArchived, refresh }) => {
    const query = new URLSearchParams()
    if (includeArchived) query.set('includeArchived', '1')
    if (refresh) query.set('refresh', '1')
    const response = await fetch(`/gateway/notifications?${query.toString()}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    const body = (await response.json()) as {
      notifications: GatewayNotification[]
      unreadCount: number
    }
    return {
      unreadCount: body.unreadCount,
      notifications: body.notifications.map((item) => ({
        id: item.id,
        kind: item.kind,
        featureId: '',
        title: item.title,
        ...(item.body ? { body: item.body } : {}),
        dedupeKey: `${item.sourceId}:${item.id}`,
        createdAt: item.createdAt,
        ...(item.readAt ? { readAt: item.readAt } : {}),
        ...(item.archivedAt ? { archivedAt: item.archivedAt } : {}),
        projectName: item.projectName,
        projectPath: item.sourceId,
        url: item.url,
      })),
    }
  },
  archive: ({ archived, items }) =>
    gatewayPost('/gateway/notifications/archive', { archived, ...gatewayItems(items) }),
  markRead: ({ items }) =>
    gatewayPost('/gateway/notifications/read', gatewayItems(items)),
})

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
  /** The phone header constrains the inbox to the area above the navigation bar. */
  placement?: 'rail' | 'titlebar' | 'phone'
  /** `desktop` reads every project's inbox from the desktop host. */
  source?: 'project' | 'desktop'
}) {
  const anchorToTrigger = props.placement === 'titlebar'
  const phone = props.placement === 'phone'
  const [phoneBoundary, setPhoneBoundary] = useState<Element | null>(null)
  const locatePhoneBoundary = useCallback((element: HTMLSpanElement | null) => {
    setPhoneBoundary(
      element?.closest('[data-phone-root]')?.querySelector('[data-phone-visible-area]') ??
        null,
    )
  }, [])
  const [open, setOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmArchiveAll, setConfirmArchiveAll] = useState(false)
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
  const source = useMemo(
    () =>
      (props.source === 'desktop' ? desktopSource() : null) ??
      (gatewayScope() ? gatewaySource() : null) ??
      projectSource({ scope }),
    [props.source, scope],
  )
  const { data, error, mutate } = useSWR<NotificationListResponse>(
    [source.key, showArchived],
    () => source.list({ includeArchived: showArchived, refresh: false }),
    {
      refreshInterval: 30_000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )

  const sync = useCallback(async (): Promise<void> => {
    try {
      await source.list({ includeArchived: showArchived, refresh: true })
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [mutate, source, showArchived])

  useEffect(() => {
    if (source.syncInBackground) void sync()
  }, [source, sync])

  useEffect(() => {
    if (!open) return
    void sync()
  }, [open, sync])

  useEffect(() => {
    if (!source.syncInBackground) return
    const timer = window.setInterval(() => {
      void sync()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [source, sync])

  useEffect(() => source.subscribe?.(() => void mutate()), [source, mutate])

  const archive = async (next: {
    items?: NotificationItem[]
    archived: boolean
  }): Promise<void> => {
    setBusy(next.items?.[0]?.id ?? 'all')
    try {
      await source.archive(next)
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  const markRead = async (items?: NotificationItem[]): Promise<void> => {
    if (!items) setBusy('read-all')
    try {
      await source.markRead(items ? { items } : {})
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (!items) setBusy(null)
    }
  }

  const notifications = data?.notifications ?? []
  const unread = data?.unreadCount ?? 0

  return (
    <span
      ref={phone ? locatePhoneBoundary : undefined}
      className={cn('inline-flex', props.className)}
    >
      <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
        <PopoverPrimitive.Trigger asChild>
          <Button
            type='button'
            variant={anchorToTrigger ? 'titlebar' : 'ghost'}
            size={anchorToTrigger ? 'icon-xs' : 'icon-sm'}
            className={cn(
              'relative',
              anchorToTrigger && '[app-region:no-drag]',
              phone && 'size-10',
            )}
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
        {anchorToTrigger ? null : (
          <PopoverPrimitive.Anchor asChild>
            <span
              aria-hidden='true'
              className='pointer-events-none absolute inset-x-0 top-full h-0'
            />
          </PopoverPrimitive.Anchor>
        )}
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            // The archive-all confirmation takes focus; keep the inbox open behind it.
            onFocusOutside={(event) => {
              if (confirmArchiveAll) event.preventDefault()
            }}
            onInteractOutside={(event) => {
              if (confirmArchiveAll) event.preventDefault()
            }}
            align={anchorToTrigger ? 'end' : 'center'}
            side='bottom'
            sideOffset={6}
            collisionPadding={8}
            collisionBoundary={phoneBoundary ?? undefined}
            aria-label='Notifications'
            className={cn(
              'z-50 flex flex-col',
              anchorToTrigger
                ? 'w-[min(360px,calc(100vw-2rem))]'
                : phone
                  ? 'w-[min(var(--radix-popover-trigger-width),calc(100vw-2rem))] max-w-[var(--radix-popover-content-available-width)] max-h-[var(--radix-popover-content-available-height)] overflow-hidden'
                  : 'w-[min(360px,var(--radix-popover-trigger-width),calc(100vw-2rem))]',
              'rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none',
            )}
          >
            <div className='flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1.5'>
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
              {!showArchived && notifications.length > 0 ? (
                <div className='flex items-center gap-0.5'>
                  {unread > 0 ? (
                    <Button
                      type='button'
                      size='sm'
                      variant='ghost'
                      className='h-7 gap-1 px-2 text-[11px]'
                      disabled={busy !== null}
                      onClick={() => void markRead()}
                    >
                      <CheckIcon aria-hidden='true' className='size-3' />
                      Read all
                    </Button>
                  ) : null}
                  <Button
                    type='button'
                    size='sm'
                    variant='ghost'
                    className='h-7 gap-1 px-2 text-[11px]'
                    disabled={busy !== null}
                    onClick={() => setConfirmArchiveAll(true)}
                  >
                    <CheckCheckIcon aria-hidden='true' className='size-3' />
                    Archive all
                  </Button>
                </div>
              ) : null}
            </div>
            <ul
              aria-label={`${props.source === 'desktop' ? 'All projects' : scopeLabel({ scope })} notifications`}
              aria-live='polite'
              className={cn(
                'flex min-h-0 list-none flex-col overflow-y-auto overscroll-contain p-0',
                phone ? 'flex-1' : 'max-h-80',
              )}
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
              {!data && !error
                ? [0, 1, 2].map((item) => (
                    <li
                      key={item}
                      role={item === 0 ? 'status' : undefined}
                      aria-label={item === 0 ? 'Loading notifications' : undefined}
                      aria-hidden={item === 0 ? undefined : true}
                      className='flex items-center gap-2 border-b border-border/60 px-3 py-2.5 last:border-b-0'
                    >
                      <Skeleton className='size-3 shrink-0 rounded-full' />
                      <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                        <Skeleton className='h-3.5 w-3/4' />
                        <Skeleton className='h-3 w-1/2' />
                      </div>
                      <Skeleton className='size-6 shrink-0 rounded-md' />
                    </li>
                  ))
                : null}
              {error ? (
                <p role='alert' className='p-3 text-xs text-destructive'>
                  Notifications unavailable:{' '}
                  {error instanceof Error ? error.message : String(error)}
                </p>
              ) : null}
              {data?.errors?.map((failure) => (
                <p
                  key={failure.projectName}
                  role='alert'
                  className='mx-2 mt-2 truncate text-[11px] text-destructive'
                  title={failure.message}
                >
                  {failure.projectName}: notifications unavailable
                </p>
              ))}
              {data && notifications.length === 0 ? (
                <p className='p-4 text-center text-xs text-muted-foreground'>
                  {showArchived
                    ? 'No archived notifications in this view.'
                    : 'No notifications in this view.'}
                </p>
              ) : null}
              {notifications.map((notification) => (
                <li
                  key={`${notification.projectPath ?? ''}:${notification.id}`}
                  className='shrink-0 border-b border-border/60 last:border-b-0'
                >
                  <SwipeActionRow
                    enabled={phone && busy === null}
                    label={notification.archivedAt ? 'Restore' : 'Archive'}
                    icon={
                      notification.archivedAt ? (
                        <Undo2Icon className='size-4' />
                      ) : (
                        <ArchiveIcon className='size-4' />
                      )
                    }
                    onSwipe={() =>
                      void archive({
                        items: [notification],
                        archived: !notification.archivedAt,
                      })
                    }
                  >
                    <div className='group flex items-stretch gap-1 bg-popover px-1'>
                      <button
                        type='button'
                        className='flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
                        onClick={() => {
                          if (!notification.readAt && !notification.archivedAt)
                            void markRead([notification])
                          if (notification.url) window.location.assign(notification.url)
                          else props.onOpen(notification)
                          setOpen(false)
                        }}
                      >
                        <span className='flex min-w-0 items-center gap-1.5'>
                          {notification.kind === 'email' ? (
                            <MailIcon
                              aria-hidden='true'
                              className='size-3 shrink-0 text-info'
                            />
                          ) : notification.kind === 'conversation-activity' ? (
                            <MessageCircleMoreIcon
                              aria-hidden='true'
                              className='size-3 shrink-0 text-primary'
                            />
                          ) : (
                            <span
                              className={cn(
                                'size-1.5 shrink-0 rounded-full',
                                notification.kind === 'merge-review'
                                  ? 'bg-review'
                                  : 'bg-info',
                              )}
                              aria-hidden='true'
                            />
                          )}
                          <span
                            className={cn(
                              'truncate text-xs',
                              notification.readAt
                                ? 'text-muted-foreground'
                                : 'font-medium',
                            )}
                          >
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
                        <span className='flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground'>
                          {notification.projectName ? (
                            <>
                              <span className='truncate text-muted-foreground/80'>
                                {notification.projectName}
                              </span>
                              <span aria-hidden='true'>·</span>
                            </>
                          ) : null}
                          <span className='shrink-0'>
                            {notification.kind === 'merge-review'
                              ? 'Merge review'
                              : notification.kind === 'email'
                                ? 'Email'
                                : notification.kind === 'conversation-activity'
                                  ? 'Conversation'
                                  : notification.kind === 'attention'
                                    ? 'Needs input'
                                    : 'Agent activity'}
                          </span>
                          <span aria-hidden='true'>·</span>
                          <span className='shrink-0'>
                            {formatRelative({ iso: notification.createdAt })}
                          </span>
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
                        className={cn(
                          'my-1 self-center rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-50',
                          phone && 'flex size-10 items-center justify-center',
                        )}
                        disabled={busy !== null}
                        onClick={() =>
                          void archive({
                            items: [notification],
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
                    </div>
                  </SwipeActionRow>
                </li>
              ))}
            </ul>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      <AlertDialog open={confirmArchiveAll} onOpenChange={setConfirmArchiveAll}>
        <AlertDialogContent size='sm'>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive all notifications?</AlertDialogTitle>
            <AlertDialogDescription>
              {notifications.length === 1
                ? 'The notification in this view moves to Archived.'
                : `All ${notifications.length} notifications in this view move to Archived.`}{' '}
              You can restore them from there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void archive({ archived: true })}>
              Archive all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </span>
  )
}
