import { Button } from '../../../../../components/ui/button'

export type ConversationAlertsProps = {
  /** The run's last error, unless the thread already shows it as a message. */
  lastError: string | null
  /** A runtime problem the model settings can fix, such as a missing provider. */
  runtimeError: string | null
  onOpenSettings: () => void
  /** Queue, draft storage, and action failures, shown in this order. */
  errors: (string | null)[]
}

/** Errors shown above the conversation thread. */
export function ConversationAlerts(props: ConversationAlertsProps) {
  return (
    <>
      {props.lastError ? (
        <p
          role='alert'
          className='shrink-0 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        >
          {props.lastError}
        </p>
      ) : null}
      {props.runtimeError ? (
        <div
          role='alert'
          className='flex shrink-0 flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        >
          <p>{props.runtimeError}</p>
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={props.onOpenSettings}
          >
            Open model settings
          </Button>
        </div>
      ) : null}
      {props.errors.map((error, index) =>
        error ? (
          <p key={index} role='alert' className='shrink-0 text-xs text-destructive'>
            {error}
          </p>
        ) : null,
      )}
    </>
  )
}
