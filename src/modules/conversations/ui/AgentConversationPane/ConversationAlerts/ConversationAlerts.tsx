import { Button } from '../../../../../components/ui/button'
import {
  ErrorFixLinks,
  ErrorWithFix,
} from '../../../../../components/ui/ErrorFixLinks/ErrorFixLinks'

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
        <ErrorWithFix
          message={props.lastError}
          className='shrink-0 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        />
      ) : null}
      {props.runtimeError ? (
        <div
          role='alert'
          className='flex shrink-0 flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        >
          <p>{props.runtimeError}</p>
          <div className='flex flex-wrap gap-2'>
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={props.onOpenSettings}
            >
              Open model settings
            </Button>
            {/* The model settings button covers General settings already. */}
            <ErrorFixLinks
              message={props.runtimeError.replace(/General settings/g, '')}
            />
          </div>
        </div>
      ) : null}
      {props.errors.map((error, index) =>
        error ? (
          <ErrorWithFix
            key={index}
            message={error}
            className='shrink-0 text-xs text-destructive'
          />
        ) : null,
      )}
    </>
  )
}
