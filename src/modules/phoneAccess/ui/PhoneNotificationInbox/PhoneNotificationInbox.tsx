import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  Archive,
  Bell,
  Check,
  CheckCheck,
  Inbox,
  Mail,
  MessageSquare,
  Undo2,
  X,
} from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from '../../../../lib/utils'
import {
  archivePhoneNotifications,
  markPhoneNotificationsRead,
  readPhoneNotifications,
  type PhoneNotification,
} from '../gatewayApi/gatewayApi'

const formatRelative = (props: { iso: string }): string => {
  const time = Date.parse(props.iso)
  if (!Number.isFinite(time)) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return 'Just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86_400)}d ago`
}

const kindLabel = (props: { kind: PhoneNotification['kind'] }): string => {
  if (props.kind === 'email') return 'Email'
  if (props.kind === 'merge-review') return 'Merge review'
  if (props.kind === 'conversation-activity') return 'Conversation'
  if (props.kind === 'attention') return 'Needs input'
  return 'Agent activity'
}

const navigateToNotification = (props: { url: string }): void => {
  const hashIndex = props.url.indexOf('#')
  if (hashIndex >= 0) {
    window.location.hash = props.url.slice(hashIndex)
    return
  }
  window.location.assign(props.url)
}

/**
 * In-app notification bell and full inbox sheet for the Phone PWA. Reads from
 * the same desktop host notification hub as Mac so read/archive state stays in sync.
 */
export function PhoneNotificationBell() {
  const [open, setOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data, error, mutate } = useSWR(
    ['/gateway/notifications', showArchived],
    () => readPhoneNotifications({ includeArchived: showArchived }),
    { refreshInterval: 15_000, revalidateOnFocus: true },
  )

  useEffect(() => {
    if (!open) return
    void readPhoneNotifications({ includeArchived: showArchived, refresh: true })
      .then((next) => mutate(next, { revalidate: false }))
      .catch(() => undefined)
  }, [open, showArchived, mutate])

  const unread = data?.unreadCount ?? 0
  const notifications = data?.notifications ?? []

  const markRead = async (items?: PhoneNotification[]): Promise<void> => {
    setBusy(true)
    try {
      await markPhoneNotificationsRead(
        items
          ? { items: items.map((item) => ({ sourceId: item.sourceId, id: item.id })) }
          : undefined,
      )
      await mutate()
    } finally {
      setBusy(false)
    }
  }

  const setArchived = async (props: {
    archived: boolean
    items?: PhoneNotification[]
  }): Promise<void> => {
    setBusy(true)
    try {
      await archivePhoneNotifications({
        archived: props.archived,
        ...(props.items
          ? {
              items: props.items.map((item) => ({
                sourceId: item.sourceId,
                id: item.id,
              })),
            }
          : {}),
      })
      await mutate()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className='relative inline-flex'>
        <Button
          variant='outline'
          size='icon-lg'
          className='size-11 touch-manipulation'
          aria-label={
            unread > 0 ? `Open notifications, ${unread} unread` : 'Open notifications'
          }
          onClick={() => setOpen(true)}
        >
          <Bell />
        </Button>
        {unread > 0 ? (
          <span
            aria-hidden='true'
            className='pointer-events-none absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground'
          >
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </div>

      {open ? (
        <div
          role='dialog'
          aria-modal='true'
          aria-label='Notifications'
          className='fixed inset-0 z-50 flex flex-col bg-background'
        >
          <header className='flex shrink-0 items-center justify-between gap-2 border-b px-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-3'>
            <h2 className='text-base font-semibold tracking-tight'>Notifications</h2>
            <Button
              variant='outline'
              size='icon-lg'
              className='size-11 touch-manipulation'
              aria-label='Close notifications'
              onClick={() => setOpen(false)}
            >
              <X />
            </Button>
          </header>

          <div className='flex items-center justify-between gap-2 border-b px-3 py-2'>
            <div role='group' aria-label='Notification view' className='flex gap-1'>
              <button
                type='button'
                aria-pressed={!showArchived}
                onClick={() => setShowArchived(false)}
                className={cn(
                  'inline-flex h-8 touch-manipulation items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors',
                  !showArchived
                    ? 'bg-secondary text-secondary-foreground'
                    : 'text-muted-foreground',
                )}
              >
                <Inbox aria-hidden='true' className='size-3.5' />
                Inbox
                <span className='tabular-nums'>{unread}</span>
              </button>
              <button
                type='button'
                aria-pressed={showArchived}
                onClick={() => setShowArchived(true)}
                className={cn(
                  'inline-flex h-8 touch-manipulation items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors',
                  showArchived
                    ? 'bg-secondary text-secondary-foreground'
                    : 'text-muted-foreground',
                )}
              >
                <Archive aria-hidden='true' className='size-3.5' />
                Archived
              </button>
            </div>
            {!showArchived && notifications.length > 0 ? (
              <div className='flex items-center gap-1'>
                {unread > 0 ? (
                  <button
                    type='button'
                    disabled={busy}
                    onClick={() => void markRead()}
                    className='inline-flex h-8 touch-manipulation items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground active:bg-muted disabled:opacity-50'
                  >
                    <Check aria-hidden='true' className='size-3.5' />
                    Read all
                  </button>
                ) : null}
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => void setArchived({ archived: true })}
                  className='inline-flex h-8 touch-manipulation items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground active:bg-muted disabled:opacity-50'
                >
                  <CheckCheck aria-hidden='true' className='size-3.5' />
                  Archive all
                </button>
              </div>
            ) : null}
          </div>

          <ul className='flex flex-1 list-none flex-col overflow-y-auto p-0 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]'>
            {!data && !error ? (
              [0, 1, 2, 3].map((index) => (
                <li
                  key={index}
                  className='flex items-center gap-1 border-b border-border/60 px-2 last:border-b-0'
                >
                  <div className='flex min-w-0 flex-1 flex-col gap-1.5 px-2 py-3'>
                    <div className='flex items-center gap-1.5'>
                      <Skeleton className='size-3.5 shrink-0 rounded-full' />
                      <Skeleton className='h-3.5 w-3/5' />
                    </div>
                    <Skeleton className='h-3 w-11/12' />
                    <Skeleton className='h-2.5 w-2/5' />
                  </div>
                  <Skeleton className='my-2 size-9 shrink-0 rounded-lg' />
                </li>
              ))
            ) : error ? (
              <p role='alert' className='p-4 text-center text-xs text-destructive'>
                {error instanceof Error ? error.message : String(error)}
              </p>
            ) : notifications.length === 0 ? (
              <p className='p-8 text-center text-sm text-muted-foreground'>
                {showArchived ? 'No archived notifications.' : 'No notifications yet.'}
              </p>
            ) : (
              notifications.map((item) => (
                <li
                  key={`${item.sourceId}:${item.id}`}
                  className='flex items-stretch gap-1 border-b border-border/60 px-2 last:border-b-0'
                >
                  <button
                    type='button'
                    onClick={() => {
                      if (!item.readAt && !item.archivedAt) void markRead([item])
                      setOpen(false)
                      navigateToNotification({ url: item.url })
                    }}
                    className='flex min-w-0 flex-1 touch-manipulation flex-col gap-0.5 rounded-lg px-2 py-3 text-left active:bg-muted/60'
                  >
                    <span className='flex min-w-0 items-center gap-1.5'>
                      {item.kind === 'email' ? (
                        <Mail
                          aria-hidden='true'
                          className='size-3.5 shrink-0 text-info'
                        />
                      ) : item.kind === 'conversation-activity' ? (
                        <MessageSquare
                          aria-hidden='true'
                          className='size-3.5 shrink-0 text-primary'
                        />
                      ) : (
                        <span
                          aria-hidden='true'
                          className={cn(
                            'size-2 shrink-0 rounded-full',
                            item.kind === 'merge-review' ? 'bg-review' : 'bg-info',
                          )}
                        />
                      )}
                      <span
                        className={cn(
                          'truncate text-sm',
                          item.readAt ? 'text-muted-foreground' : 'font-semibold',
                        )}
                      >
                        {item.title}
                      </span>
                    </span>
                    {item.body ? (
                      <span className='line-clamp-2 text-xs text-muted-foreground'>
                        {item.body}
                      </span>
                    ) : null}
                    <span className='flex items-center gap-1.5 text-[11px] text-muted-foreground'>
                      <span className='truncate'>{item.projectName}</span>
                      <span aria-hidden='true'>·</span>
                      <span className='shrink-0'>{kindLabel({ kind: item.kind })}</span>
                      <span aria-hidden='true'>·</span>
                      <span className='shrink-0'>
                        {formatRelative({ iso: item.createdAt })}
                      </span>
                    </span>
                  </button>
                  <button
                    type='button'
                    disabled={busy}
                    aria-label={
                      item.archivedAt ? `Restore ${item.title}` : `Archive ${item.title}`
                    }
                    onClick={() =>
                      void setArchived({
                        items: [item],
                        archived: !item.archivedAt,
                      })
                    }
                    className='my-2 flex size-9 shrink-0 touch-manipulation items-center justify-center self-center rounded-lg text-muted-foreground active:bg-muted disabled:opacity-50'
                  >
                    {item.archivedAt ? (
                      <Undo2 aria-hidden='true' className='size-4' />
                    ) : (
                      <Archive aria-hidden='true' className='size-4' />
                    )}
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </>
  )
}

/**
 * Foreground toast banner for the Phone PWA. Since OS Web Push is suppressed
 * while the PWA is open, new unread notifications arriving in the foreground
 * surface briefly as a tappable toast.
 */
export function PhoneNotificationToast(props: { enabled: boolean }) {
  const seen = useRef<Set<string> | null>(null)
  const [toast, setToast] = useState<PhoneNotification | null>(null)
  const { data } = useSWR(
    props.enabled ? ['/gateway/notifications', false] : null,
    () => readPhoneNotifications({ includeArchived: false }),
    { refreshInterval: 15_000, revalidateOnFocus: true },
  )

  useEffect(() => {
    if (!data) return
    const nextIds = new Set(
      data.notifications.map((item) => `${item.sourceId}:${item.id}`),
    )
    if (!seen.current) {
      seen.current = nextIds
      return
    }
    const previous = seen.current
    const fresh = data.notifications.find(
      (item) =>
        !item.readAt && !item.archivedAt && !previous.has(`${item.sourceId}:${item.id}`),
    )
    previous.forEach((key) => nextIds.add(key))
    seen.current = nextIds
    if (fresh && document.visibilityState === 'visible') {
      setToast(fresh)
    }
  }, [data])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(timer)
  }, [toast])

  if (!toast) return null

  return (
    <div
      role='status'
      aria-live='polite'
      className='fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-50 mx-auto flex max-w-md items-start gap-2.5 rounded-2xl border bg-popover/95 p-3 text-popover-foreground shadow-xl backdrop-blur-xl'
    >
      <button
        type='button'
        onClick={() => {
          const target = toast
          setToast(null)
          void markPhoneNotificationsRead({
            items: [{ sourceId: target.sourceId, id: target.id }],
          }).catch(() => undefined)
          navigateToNotification({ url: target.url })
        }}
        className='flex min-w-0 flex-1 touch-manipulation flex-col gap-0.5 text-left'
      >
        <span className='truncate text-xs font-semibold'>{toast.title}</span>
        {toast.body ? (
          <span className='line-clamp-2 text-[11px] text-muted-foreground'>
            {toast.body}
          </span>
        ) : null}
        <span className='truncate text-[10px] text-muted-foreground/80'>
          {toast.projectName}
        </span>
      </button>
      <button
        type='button'
        aria-label='Dismiss notification'
        onClick={() => setToast(null)}
        className='flex size-8 shrink-0 touch-manipulation items-center justify-center rounded-full text-muted-foreground active:bg-muted'
      >
        <X className='size-4' />
      </button>
    </div>
  )
}
