import { type ReactNode } from 'react'
import {
  CheckIcon,
  LoaderIcon,
  PencilIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from 'lucide-react'

import { usePhoneLayout } from '../../lib/host/usePhoneLayout'
import { cn } from '../../lib/utils'
import { SwipeActionRow } from '../SwipeActionRow/SwipeActionRow'
import { PinStateIcon } from '../ui/PinStateIcon'

export type ConversationRowStatus = 'working' | 'failed' | 'finished' | 'idle'

// An idle, read conversation shows no dot.
const statusDot: Record<ConversationRowStatus, string | null> = {
  working: 'bg-info',
  failed: 'bg-destructive',
  finished: 'bg-success',
  idle: null,
}

/**
 * A running row's border: a faint outline with a white arc circling
 * it. The arc is a spinning square behind a 1px inset fill, so only the edge
 * shows; reduced motion keeps the still outline.
 */
function WorkingBorder() {
  return (
    <span
      aria-hidden='true'
      className='pointer-events-none absolute -inset-px overflow-hidden rounded-[inherit] bg-foreground/15'
    >
      <span className='absolute top-1/2 left-1/2 aspect-square w-[200%] -translate-x-1/2 -translate-y-1/2 animate-[spin_3s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0%,transparent_70%,var(--color-foreground)_100%)] motion-reduce:hidden' />
      <span className='absolute inset-px rounded-[calc(var(--radius-xl)-1px)] bg-background'>
        <span className='absolute inset-0 rounded-[inherit] bg-card/40 transition-colors group-hover:bg-muted/50' />
      </span>
    </span>
  )
}

/**
 * One row in the sidebar conversation list. Feature agents, task agents, and
 * general agent conversations all use this row: the status dot, the unread
 * indicator, the draft or message-match preview, and the same hover actions
 * wherever the runtime supports them. Pinned rows are listed under a Pinned
 * heading (`ConversationSection`), so the row itself carries no pin marker.
 */
export function ConversationRow(props: {
  title: string
  status: ConversationRowStatus
  timestamp?: ReactNode
  detail?: ReactNode
  meta?: ReactNode
  error?: string | null
  draft?: string | null
  messageMatch?: string | null
  pinned?: boolean
  unread?: boolean
  /** A message is held until the shared checkout is free. */
  waiting?: boolean
  settled?: boolean
  /** A settle or un-settle request is in flight. */
  settling?: boolean
  openLabel?: string
  onOpen: () => void
  onTogglePin?: () => void
  onToggleSettled?: () => void
  onDiscardDraft?: () => void
  onDelete?: () => void
}) {
  const phone = usePhoneLayout()
  const hasActions = Boolean(
    (!props.settled && props.onTogglePin) ||
    props.onToggleSettled ||
    (props.draft && props.onDiscardDraft) ||
    props.onDelete,
  )
  const unreadDot =
    props.unread && (props.status === 'idle' || props.status === 'finished')
  const working = props.status === 'working'
  // Waiting to send outranks the resting states: it is what happens next.
  const dotClass = props.waiting
    ? 'bg-warning'
    : unreadDot
      ? 'bg-primary'
      : statusDot[props.status]
  const dotTitle = props.waiting ? 'Waiting to send' : unreadDot ? 'Unread' : undefined
  return (
    <li>
      <SwipeActionRow
        enabled={phone && Boolean(props.onToggleSettled) && !props.settling}
        label={props.settled ? 'Un-settle' : 'Settle'}
        icon={
          props.settled ? (
            <Undo2Icon className='size-4' />
          ) : (
            <CheckIcon className='size-4' />
          )
        }
        onSwipe={() => props.onToggleSettled?.()}
      >
        <div
          className={cn(
            'group relative flex items-stretch rounded-xl border transition-colors',
            working
              ? 'border-transparent'
              : 'border-border/70 bg-card/40 hover:border-border hover:bg-muted/50',
            props.settled && 'opacity-60',
          )}
        >
          {working ? <WorkingBorder /> : null}
          <button
            data-search-result
            type='button'
            onClick={props.onOpen}
            aria-label={props.openLabel}
            className='relative flex min-w-0 flex-1 flex-col gap-1 px-3 py-2.5 text-left focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
          >
            <span className='flex w-full min-w-0 items-center gap-1.5'>
              {working ? (
                <span className='sr-only'>Running</span>
              ) : dotClass ? (
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    // Unread lights the resting dot; failed keeps its colour.
                    dotClass,
                  )}
                  title={dotTitle}
                  aria-hidden='true'
                />
              ) : null}
              {!working && props.waiting ? (
                <span className='sr-only'>Waiting to send</span>
              ) : null}
              {props.unread ? <span className='sr-only'>Unread</span> : null}
              <span className='truncate text-sm font-medium text-foreground'>
                {props.title}
              </span>
              {props.timestamp ? (
                <span
                  className={cn(
                    'ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground transition-opacity',
                    hasActions &&
                      'sm:group-hover:opacity-0 sm:group-focus-within:opacity-0',
                    hasActions && props.settling && 'sm:opacity-0',
                  )}
                >
                  <span className='tabular-nums'>{props.timestamp}</span>
                </span>
              ) : null}
            </span>
            {props.detail ? (
              <span className='truncate text-xs text-muted-foreground'>
                {props.detail}
              </span>
            ) : null}
            {props.meta ? (
              <span className='flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground'>
                {props.meta}
              </span>
            ) : null}
            {props.error ? (
              <span className='truncate text-xs text-destructive'>{props.error}</span>
            ) : null}
            {props.messageMatch ? (
              <span className='line-clamp-2 text-xs text-muted-foreground'>
                “{props.messageMatch}”
              </span>
            ) : props.draft ? (
              <span className='flex min-w-0 items-center gap-1 text-xs text-muted-foreground'>
                <PencilIcon aria-hidden='true' className='size-3 shrink-0' />
                <span className='truncate'>
                  Draft: {props.draft.replace(/\s+/g, ' ').slice(0, 80)}
                </span>
              </span>
            ) : null}
          </button>
          <div
            className={cn(
              'relative flex shrink-0 flex-row items-center justify-center gap-1 px-1 opacity-100 transition-opacity sm:pointer-events-none sm:absolute sm:top-2 sm:right-2 sm:gap-0.5 sm:px-0 sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100',
              // Disabling the button drops its focus; keep the spinner in view.
              props.settling && 'sm:pointer-events-auto sm:opacity-100',
            )}
          >
            {props.settled ? null : (
              <>
                {props.onTogglePin ? (
                  <button
                    type='button'
                    aria-label={props.pinned ? 'Unpin conversation' : 'Pin conversation'}
                    title={props.pinned ? 'Unpin conversation' : 'Pin conversation'}
                    aria-pressed={props.pinned === true}
                    className='flex min-h-9 min-w-9 touch-manipulation items-center justify-center rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-0 sm:min-w-0 sm:p-1'
                    onClick={props.onTogglePin}
                  >
                    <PinStateIcon
                      pinned={props.pinned === true}
                      className='size-4 sm:size-3'
                    />
                  </button>
                ) : null}
              </>
            )}
            {props.onToggleSettled ? (
              <button
                type='button'
                aria-label={
                  props.settled ? 'Un-settle conversation' : 'Settle conversation'
                }
                title={props.settled ? 'Un-settle conversation' : 'Settle conversation'}
                className='flex min-h-9 min-w-9 touch-manipulation items-center justify-center rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none sm:min-h-0 sm:min-w-0 sm:p-1'
                disabled={props.settling}
                aria-busy={props.settling}
                onClick={props.onToggleSettled}
              >
                {props.settling ? (
                  <LoaderIcon className='size-4 motion-safe:animate-spin sm:size-3' />
                ) : props.settled ? (
                  <Undo2Icon className='size-4 sm:size-3' />
                ) : (
                  <CheckIcon className='size-4 sm:size-3' />
                )}
              </button>
            ) : null}
            {props.draft && props.onDiscardDraft ? (
              <button
                type='button'
                aria-label='Discard draft'
                title='Discard draft'
                className='flex min-h-9 min-w-9 touch-manipulation items-center justify-center rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-0 sm:min-w-0 sm:p-1'
                onClick={props.onDiscardDraft}
              >
                <XIcon className='size-4 sm:size-3' />
              </button>
            ) : null}
            {props.onDelete ? (
              <button
                type='button'
                aria-label='Delete conversation'
                title='Delete conversation'
                className='flex min-h-9 min-w-9 touch-manipulation items-center justify-center rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:min-h-0 sm:min-w-0 sm:p-1'
                onClick={props.onDelete}
              >
                <Trash2Icon className='size-4 sm:size-3' />
              </button>
            ) : null}
          </div>
        </div>
      </SwipeActionRow>
    </li>
  )
}
