import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArchiveIcon,
  BellIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleAlertIcon,
  InboxIcon,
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
import { cn } from 'cn'
import { gatewayScope } from '../../../utils/host/host/gatewayScope'
import { NotificationRow } from './NotificationRow/NotificationRow'
import {
  type NotificationItem,
  desktopSource,
  gatewaySource,
  projectSource,
  type NotificationListResponse,
} from './notificationSources/notificationSources'
import { scopeLabel } from './utils/notificationLabels/notificationLabels'
import type { NotificationScopeView } from './notificationSources/notificationSources'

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
                  <NotificationRow
                    notification={notification}
                    phone={phone}
                    idle={busy === null}
                    onOpen={() => {
                      if (!notification.readAt && !notification.archivedAt)
                        void markRead([notification])
                      if (notification.url) window.location.assign(notification.url)
                      else props.onOpen(notification)
                      setOpen(false)
                    }}
                    onToggleArchive={() =>
                      void archive({
                        items: [notification],
                        archived: !notification.archivedAt,
                      })
                    }
                  />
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
