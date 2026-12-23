import type { OptimisticChatMessage } from '../../../lib/useOptimisticMessages/useOptimisticMessages'
import { useState } from 'react'
import {
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '../../../../../components/ui/tooltip'
import { cn } from 'cn'
import { QueuedAttachments } from '../../QueuedAttachments/QueuedAttachments'
import { CheckIcon, CopyIcon, RefreshCwIcon, Trash2Icon, ClockIcon } from 'lucide-react'

/**
 * A user message still in flight. It uses the same bubble, timestamp, and hover
 * actions as a recorded message, plus the failure reason and a retry action.
 */
export function OptimisticConversationMessage(props: {
  message: OptimisticChatMessage
  compact: boolean
  onRetry: (message: OptimisticChatMessage) => void
  onDelete: (id: string) => void
  /** Why Resend cannot run right now; omitted when it can. */
  resendBlockedReason?: string | null
}) {
  const [copied, setCopied] = useState(false)
  const { message } = props
  const className = props.compact
    ? message.failed
      ? 'ml-auto max-w-[85%] rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive'
      : 'ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'
    : message.failed
      ? 'rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive'
      : 'rounded-md border p-3 text-xs'
  const time = message.createdAt
    ? new Date(message.createdAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''
  return (
    <TooltipProvider delayDuration={250}>
      <div id={`message-${message.id}`} className='group ml-auto flex w-full flex-col'>
        <div className={cn('flex flex-col', className)}>
          <span className='sr-only'>You: </span>
          {props.compact ? null : (
            <div className='mb-1 text-xs font-medium text-muted-foreground'>You</div>
          )}
          <p className='whitespace-pre-wrap break-words [overflow-wrap:anywhere]'>
            {message.text}
          </p>
          {message.files?.length ? (
            <div className='mt-1.5'>
              <QueuedAttachments files={message.files} />
            </div>
          ) : message.attachments?.length ? (
            <p className='mt-1 text-[11px] opacity-70'>
              {message.attachments.join(', ')}
            </p>
          ) : null}
          {message.failed ? (
            <div className='mt-1 flex items-center gap-2 text-[11px]'>
              <span>Not sent: {message.failed}</span>
              <button
                type='button'
                className='underline underline-offset-2'
                onClick={() => props.onRetry(message)}
              >
                Retry
              </button>
            </div>
          ) : null}
        </div>
        <div className='mt-1 flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100'>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type='button'
                aria-label='Copy message'
                className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                onClick={() => {
                  void navigator.clipboard?.writeText(message.text)
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1200)
                }}
              >
                {copied ? (
                  <CheckIcon className='size-3' />
                ) : (
                  <CopyIcon className='size-3' />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side='bottom'>
              {copied ? 'Copied' : 'Copy message'}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button gets no pointer events, so the wrapper keeps the tooltip. */}
              <span className='inline-flex'>
                <button
                  type='button'
                  aria-label='Resend message'
                  disabled={Boolean(props.resendBlockedReason)}
                  className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50'
                  onClick={() => props.onRetry(message)}
                >
                  <RefreshCwIcon className='size-3' />
                </button>
              </span>
            </TooltipTrigger>
            <TooltipContent side='bottom'>
              {props.resendBlockedReason ?? 'Resend message'}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type='button'
                aria-label='Delete message'
                className='rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
                onClick={() => props.onDelete(message.id)}
              >
                <Trash2Icon className='size-3' />
              </button>
            </TooltipTrigger>
            <TooltipContent side='bottom'>Delete message</TooltipContent>
          </Tooltip>
          {time ? (
            <span className='flex shrink-0 items-center gap-1 pl-2 text-[10px] text-muted-foreground'>
              <ClockIcon aria-hidden='true' className='size-3' />
              {time}
            </span>
          ) : null}
        </div>
      </div>
    </TooltipProvider>
  )
}
