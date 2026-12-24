import {
  ArchiveIcon,
  BellIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleAlertIcon,
  InboxIcon,
} from 'lucide-react'
import type { ComponentProps } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../components/ui/alert-dialog'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from 'cn'
import type { useNotifications } from '../useNotifications/useNotifications'

type Inbox = ReturnType<typeof useNotifications>

export function NotificationTrigger(
  props: ComponentProps<typeof Button> & {
    anchorToTrigger: boolean
    phone: boolean
    unread: number
  },
) {
  const { anchorToTrigger, phone, unread, ...buttonProps } = props
  return (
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
      {...buttonProps}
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
  )
}

export function NotificationViewBar(props: { inbox: Inbox; onMarkAllRead: () => void }) {
  const { showArchived, setShowArchived, notifications, unread, busy } = props.inbox
  const { setConfirmArchiveAll } = props.inbox
  return (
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
              onClick={props.onMarkAllRead}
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
  )
}

/** Loading, error and empty states above the notification rows. */
export function NotificationListStatus(props: { inbox: Inbox }) {
  const { actionError, data, error, notifications, showArchived } = props.inbox
  return (
    <>
      {actionError ? (
        <p
          role='alert'
          className='m-2 flex items-start gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive'
        >
          <CircleAlertIcon aria-hidden='true' className='mt-0.5 size-3 shrink-0' />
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
    </>
  )
}

export function ArchiveAllDialog(props: { inbox: Inbox }) {
  const { confirmArchiveAll, setConfirmArchiveAll, notifications, archive } = props.inbox
  return (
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
  )
}
