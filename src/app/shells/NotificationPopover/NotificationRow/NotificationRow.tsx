import {
  ArchiveIcon,
  ArrowUpRightIcon,
  MailIcon,
  MessageCircleMoreIcon,
  Undo2Icon,
} from 'lucide-react'
import { SwipeActionRow } from '../../../../components/ui/SwipeActionRow/SwipeActionRow'
import { cn } from 'cn'
import { formatNotificationBody } from '../utils/formatNotificationBody/formatNotificationBody'
import type { NotificationItem } from '../notificationSources/notificationSources'
import { formatRelative } from '../utils/notificationLabels/notificationLabels'

/** One notification: open it, archive or restore it, or swipe it away on a phone. */
export function NotificationRow(props: {
  notification: NotificationItem
  phone: boolean
  /** No archive or read request is in flight. */
  idle: boolean
  onOpen: () => void
  onToggleArchive: () => void
}) {
  const { notification } = props
  return (
    <SwipeActionRow
      enabled={props.phone && props.idle}
      label={notification.archivedAt ? 'Restore' : 'Archive'}
      icon={
        notification.archivedAt ? (
          <Undo2Icon className='size-4' />
        ) : (
          <ArchiveIcon className='size-4' />
        )
      }
      onSwipe={props.onToggleArchive}
    >
      <div className='group flex items-stretch gap-1 bg-popover px-1'>
        <button
          type='button'
          className='flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
          onClick={props.onOpen}
        >
          <span className='flex min-w-0 items-center gap-1.5'>
            {notification.kind === 'email' ? (
              <MailIcon aria-hidden='true' className='size-3 shrink-0 text-info' />
            ) : notification.kind === 'conversation-activity' ? (
              <MessageCircleMoreIcon
                aria-hidden='true'
                className='size-3 shrink-0 text-primary'
              />
            ) : (
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  notification.kind === 'merge-review' ? 'bg-review' : 'bg-info',
                )}
                aria-hidden='true'
              />
            )}
            <span
              className={cn(
                'truncate text-xs',
                notification.readAt ? 'text-muted-foreground' : 'font-medium',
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
            notification.archivedAt ? 'Restore notification' : 'Archive notification'
          }
          className={cn(
            'my-1 self-center rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-50',
            props.phone && 'flex size-10 items-center justify-center',
          )}
          disabled={!props.idle}
          onClick={props.onToggleArchive}
        >
          {notification.archivedAt ? (
            <Undo2Icon aria-hidden='true' className='size-3.5' />
          ) : (
            <ArchiveIcon aria-hidden='true' className='size-3.5' />
          )}
        </button>
      </div>
    </SwipeActionRow>
  )
}
