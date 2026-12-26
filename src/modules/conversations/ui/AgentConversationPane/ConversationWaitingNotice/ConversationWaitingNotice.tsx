import { ClockIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'
import { Button } from '../../../../../components/ui/button'
import { openConversation } from '../../../lib/openConversation/openConversation'

/**
 * Shown while the server holds this conversation's sent messages, for example
 * because another agent is working in the shared project checkout. Links to
 * the conversation holding the checkout when the server knows which one it is.
 */
export function ConversationWaitingNotice(props: {
  reason: string
  count: number
  waitingOnConversationId?: string | null
  continuing?: boolean
  onContinue?: () => void
}) {
  const waitingOn = props.waitingOnConversationId
  const hasActions = Boolean(props.onContinue || waitingOn)
  return (
    <Alert variant='warning' role='status' className='shrink-0 text-xs'>
      <ClockIcon />
      <AlertTitle className='text-xs'>
        {props.count === 1
          ? '1 message waiting to send'
          : `${props.count} messages waiting to send`}
      </AlertTitle>
      <AlertDescription className='flex flex-col items-start gap-1 text-xs'>
        <span>{props.reason} They send in order when it finishes.</span>
        {hasActions ? (
          <div className='mt-0.5 flex flex-wrap items-center gap-3'>
            {props.onContinue ? (
              <Button
                variant='link'
                size='sm'
                className='h-auto p-0 text-xs'
                disabled={props.continuing}
                onClick={props.onContinue}
              >
                {props.continuing ? 'Sending…' : 'Continue anyway'}
              </Button>
            ) : null}
            {waitingOn ? (
              <Button
                variant='link'
                size='sm'
                className='h-auto p-0 text-xs'
                onClick={() => openConversation({ conversationId: waitingOn })}
              >
                Open running chat
              </Button>
            ) : null}
          </div>
        ) : null}
      </AlertDescription>
    </Alert>
  )
}
