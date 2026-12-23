import { ClockIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'

/**
 * Shown while the server holds this conversation's sent messages, for example
 * because another agent is working in the shared project checkout.
 */
export function ConversationWaitingNotice(props: { reason: string; count: number }) {
  return (
    <Alert variant='warning' role='status' className='shrink-0 text-xs'>
      <ClockIcon />
      <AlertTitle className='text-xs'>
        {props.count === 1
          ? '1 message waiting to send'
          : `${props.count} messages waiting to send`}
      </AlertTitle>
      <AlertDescription className='text-xs'>
        {props.reason} They send in order when it finishes.
      </AlertDescription>
    </Alert>
  )
}
