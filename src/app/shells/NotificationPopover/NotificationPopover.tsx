import { useCallback, useState } from 'react'
import * as PopoverPrimitive from '../../../components/ui/popover'
import { cn } from 'cn'
import { NotificationRow } from './NotificationRow/NotificationRow'
import { type NotificationItem } from './notificationSources/notificationSources'
import { useNotifications } from './useNotifications/useNotifications'
import {
  ArchiveAllDialog,
  NotificationListStatus,
  NotificationTrigger,
  NotificationViewBar,
} from './NotificationPopoverParts/NotificationPopoverParts'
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
  const inbox = useNotifications({ scope: props.scope, source: props.source, open })
  const { scope, busy, confirmArchiveAll, archive, markRead } = inbox
  const { notifications, unread } = inbox

  return (
    <span
      ref={phone ? locatePhoneBoundary : undefined}
      className={cn('inline-flex', props.className)}
    >
      <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
        <PopoverPrimitive.Trigger asChild>
          <NotificationTrigger
            anchorToTrigger={anchorToTrigger}
            phone={phone}
            unread={unread}
          />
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
            <NotificationViewBar inbox={inbox} onMarkAllRead={() => void markRead()} />
            <ul
              aria-label={`${props.source === 'desktop' ? 'All projects' : scopeLabel({ scope })} notifications`}
              aria-live='polite'
              className={cn(
                'flex min-h-0 list-none flex-col overflow-y-auto overscroll-contain p-0',
                phone ? 'flex-1' : 'max-h-80',
              )}
            >
              <NotificationListStatus inbox={inbox} />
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
      <ArchiveAllDialog inbox={inbox} />
    </span>
  )
}
