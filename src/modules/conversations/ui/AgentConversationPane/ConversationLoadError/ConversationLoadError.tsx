import { ArrowLeftIcon } from 'lucide-react'

import { EmptyState, ErrorState } from '../../../../../components/ui/Ui'
import { Button } from '../../../../../components/ui/button'

const notFoundPattern = /not found|no longer exists|could not be found|does not exist/i

/** A conversation that failed to load: gone, or a request error with Retry. */
export function ConversationLoadError(props: {
  message: string
  onRetry: () => void
  onBack?: () => void
}) {
  return (
    <div className='flex min-h-0 flex-1 flex-col gap-3'>
      {props.onBack ? (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='w-fit px-1.5'
          onClick={props.onBack}
        >
          <ArrowLeftIcon aria-hidden='true' data-icon='inline-start' />
          Agent conversations
        </Button>
      ) : null}
      {notFoundPattern.test(props.message) ? (
        <EmptyState
          title='Conversation not found'
          body='This agent conversation is no longer available. Start a new one from an agent type.'
        />
      ) : (
        <ErrorState message={props.message} onRetry={props.onRetry} />
      )}
    </div>
  )
}
