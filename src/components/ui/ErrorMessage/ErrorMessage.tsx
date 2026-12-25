import type { ReactNode } from 'react'
import { AlertCircleIcon } from 'lucide-react'
import { cn } from 'cn'

import { Alert, AlertAction, AlertDescription, AlertTitle } from '../alert'
import { ErrorFixLinks } from '../ErrorFixLinks/ErrorFixLinks'

export type ErrorMessageProps = {
  /** Optional short heading shown above the message body. */
  title?: ReactNode
  /** Main error message. Accepts a string or custom content. */
  message?: ReactNode
  /** Alternative to `message` for rich body content. */
  children?: ReactNode
  /**
   * Optional raw error text inspected for fix links (such as General settings).
   * Defaults to `message` when `message` is a string and `showFixLinks` is true.
   */
  fixMessage?: string | null
  /** Whether to render automatic fix links when the error names a settings page. */
  showFixLinks?: boolean
  /** Action buttons rendered below the description (e.g. Retry, Open settings). */
  actions?: ReactNode
  /** Optional corner action rendered in `<AlertAction>` (e.g. Dismiss). */
  action?: ReactNode
  /** Visual density: `sm` matches compact chat notices; `default` matches page alerts. */
  size?: 'sm' | 'default'
  className?: string
}

/**
 * Standard error card built on `<Alert variant='destructive'>`, styled to match
 * the tinted warning card (`ConversationWaitingNotice`) with a leading icon,
 * optional title, wrapped message body, and optional fix links or actions.
 */
export function ErrorMessage(props: ErrorMessageProps) {
  const body = props.children ?? props.message
  if (!props.title && !body) return null

  const compact = props.size === 'sm'
  const textSize = compact ? 'text-xs' : 'text-sm'
  const resolvedFixMessage =
    props.fixMessage !== undefined
      ? props.fixMessage
      : props.showFixLinks && typeof props.message === 'string'
        ? props.message
        : null

  return (
    <Alert
      variant='destructive'
      role='alert'
      className={cn(
        'shrink-0 border-destructive/25 bg-destructive/5 text-card-foreground *:[svg]:text-destructive',
        textSize,
        props.className,
      )}
    >
      <AlertCircleIcon aria-hidden='true' />
      {props.title ? (
        <AlertTitle className={cn('text-destructive', textSize)}>
          {props.title}
        </AlertTitle>
      ) : null}
      {body || props.actions || resolvedFixMessage ? (
        <AlertDescription
          className={cn(
            'flex min-w-0 flex-col items-start gap-2 whitespace-pre-wrap break-words text-muted-foreground [overflow-wrap:anywhere]',
            textSize,
            !props.title && 'col-start-2 text-card-foreground',
          )}
        >
          {body ? <div className='min-w-0 text-pretty'>{body}</div> : null}
          {props.actions || resolvedFixMessage ? (
            <div className='flex flex-wrap items-center gap-2'>
              {props.actions}
              {resolvedFixMessage ? <ErrorFixLinks message={resolvedFixMessage} /> : null}
            </div>
          ) : null}
        </AlertDescription>
      ) : null}
      {props.action ? <AlertAction>{props.action}</AlertAction> : null}
    </Alert>
  )
}
