import { type ReactNode } from 'react'
import {
  CheckIcon,
  LoaderIcon,
  PencilIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from 'lucide-react'

import { cn } from '../../lib/utils'
import { PinStateIcon } from '../ui/PinStateIcon'

export type ConversationRowStatus = 'working' | 'failed' | 'finished' | 'idle'

const statusDot: Record<ConversationRowStatus, string> = {
  working: 'bg-info',
  failed: 'bg-destructive',
  finished: 'bg-success',
  idle: 'bg-muted-foreground/40',
}

/**
 * One row in the sidebar conversation list. Feature agents, task agents, and
 * general agent conversations all use this row: the status dot, pin and unread
 * indicators, the draft or message-match preview, and the same hover actions
 * wherever the runtime supports them.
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
  const hasActions = Boolean(
    (!props.settled && props.onTogglePin) ||
    props.onToggleSettled ||
    (props.draft && props.onDiscardDraft) ||
    props.onDelete,
  )
  return (
    <li>
      <div
        className={cn(
          'group relative flex items-stretch rounded-xl border border-border/70 bg-card/40 transition-colors hover:border-border hover:bg-muted/50',
          props.settled && 'opacity-60',
        )}
      >
        <button
          type='button'
          onClick={props.onOpen}
          aria-label={props.openLabel}
          className='flex min-w-0 flex-1 flex-col gap-1 px-3 py-2.5 text-left focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
        >
          <span className='flex w-full min-w-0 items-center gap-1.5'>
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                statusDot[props.status],
                props.status === 'working' && 'animate-pulse',
              )}
              aria-hidden='true'
            />
            <span className='truncate text-sm font-medium text-foreground'>
              {props.title}
            </span>
            {props.pinned ? (
              <PinStateIcon
                pinned
                label='Pinned'
                className='size-3 shrink-0 text-muted-foreground'
              />
            ) : null}
            {props.timestamp || props.unread ? (
              <span
                className={cn(
                  'ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground transition-opacity',
                  hasActions &&
                    'sm:group-hover:opacity-0 sm:group-focus-within:opacity-0',
                  hasActions && props.settling && 'sm:opacity-0',
                )}
              >
                {props.timestamp ? (
                  <span className='tabular-nums'>{props.timestamp}</span>
                ) : null}
                {props.unread ? (
                  <span
                    className='size-1.5 shrink-0 rounded-full bg-primary'
                    title='Unread'
                  />
                ) : null}
              </span>
            ) : null}
          </span>
          {props.detail ? (
            <span className='truncate text-xs text-muted-foreground'>{props.detail}</span>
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
            'flex shrink-0 flex-row items-center justify-center gap-0.5 px-1 opacity-100 transition-opacity sm:pointer-events-none sm:absolute sm:top-2 sm:right-2 sm:px-0 sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100',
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
                  className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                  onClick={props.onTogglePin}
                >
                  <PinStateIcon pinned={props.pinned === true} className='size-3' />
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
              className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none'
              disabled={props.settling}
              aria-busy={props.settling}
              onClick={props.onToggleSettled}
            >
              {props.settling ? (
                <LoaderIcon className='size-3 motion-safe:animate-spin' />
              ) : props.settled ? (
                <Undo2Icon className='size-3' />
              ) : (
                <CheckIcon className='size-3' />
              )}
            </button>
          ) : null}
          {props.draft && props.onDiscardDraft ? (
            <button
              type='button'
              aria-label='Discard draft'
              title='Discard draft'
              className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
              onClick={props.onDiscardDraft}
            >
              <XIcon className='size-3' />
            </button>
          ) : null}
          {props.onDelete ? (
            <button
              type='button'
              aria-label='Delete conversation'
              title='Delete conversation'
              className='rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
              onClick={props.onDelete}
            >
              <Trash2Icon className='size-3' />
            </button>
          ) : null}
        </div>
      </div>
    </li>
  )
}
