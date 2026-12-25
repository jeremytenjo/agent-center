import { Button } from '../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'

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
        <ErrorMessage size='sm' message={props.lastError} showFixLinks />
      ) : null}
      {props.runtimeError ? (
        <ErrorMessage
          size='sm'
          message={props.runtimeError}
          // The model settings button covers General settings already.
          fixMessage={props.runtimeError.replace(/General settings/g, '')}
          actions={
            <Button
              type='button'
              size='xs'
              variant='outline'
              onClick={props.onOpenSettings}
            >
              Open model settings
            </Button>
          }
        />
      ) : null}
      {props.errors.map((error, index) =>
        error ? (
          <ErrorMessage key={index} size='sm' message={error} showFixLinks />
        ) : null,
      )}
    </>
  )
}
