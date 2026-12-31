import { CalendarClockIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'

/**
 * The Scheduled button left of the filter button, always shown so people can
 * find scheduled agents before they have any. It toggles the rail between Scheduled conversations and
 * everything else, and its badge counts the Scheduled runs nobody opened yet.
 */
export function ScheduledAgentsButton(props: {
  pressed: boolean
  onToggle: () => void
  /** Scheduled conversations in the current view. */
  count?: number
  /** Unread Scheduled runs, shown as a badge on the button. */
  unreadCount?: number
}) {
  const unread = props.unreadCount ?? 0
  const label = [
    'Scheduled agents',
    props.count === undefined
      ? ''
      : `${props.count} ${props.count === 1 ? 'conversation' : 'conversations'}`,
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
      {unread ? (
        <span
          aria-hidden
          className='absolute -top-1 -right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-medium text-primary-foreground tabular-nums'
        >
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Button>
  )
}
