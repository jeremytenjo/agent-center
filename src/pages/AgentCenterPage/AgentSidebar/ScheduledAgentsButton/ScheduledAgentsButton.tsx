import { CalendarClockIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { cn } from 'cn'

/**
 * The Scheduled button left of the filter button, always shown so people can
 * find scheduled agents before they have any. It toggles the rail between Scheduled conversations and
 * everything else. Its badges count the Scheduled runs working right now and the
 * runs nobody opened yet.
 */
export function ScheduledAgentsButton(props: {
  pressed: boolean
  onToggle: () => void
  /** Scheduled conversations in the current view. */
  count?: number
  /** Unread Scheduled runs, shown as a badge on the button. */
  unreadCount?: number
  /** Scheduled runs working right now, shown as a running badge on the button. */
  runningCount?: number
}) {
  const unread = props.unreadCount ?? 0
  const running = props.runningCount ?? 0
  const label = [
    'Scheduled agents',
    props.count === undefined
      ? ''
      : `${props.count} ${props.count === 1 ? 'conversation' : 'conversations'}`,
    running ? `${running} running` : '',
    unread ? `${unread} unread ${unread === 1 ? 'run' : 'runs'}` : '',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <Button
      type='button'
      variant={props.pressed ? 'secondary' : 'ghost'}
      size='icon-sm'
      className='relative shrink-0'
      aria-label={label}
      aria-pressed={props.pressed}
      title={label}
      onClick={props.onToggle}
    >
      <CalendarClockIcon />
      {running ? (
        <span
          aria-hidden
          data-testid='scheduled-running-badge'
          className={cn(
            BADGE,
            '-top-1 -right-1 bg-info text-info-foreground motion-safe:animate-pulse',
          )}
        >
          {running > 99 ? '99+' : running}
        </span>
      ) : null}
      {unread ? (
        <span
          aria-hidden
          data-testid='scheduled-unread-badge'
          className={cn(
            BADGE,
            'bg-primary text-primary-foreground',
            // The running badge takes the top corner while runs are working.
            running ? '-right-1 -bottom-1' : '-top-1 -right-1',
          )}
        >
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Button>
  )
}

const BADGE =
  'absolute inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-medium tabular-nums'
