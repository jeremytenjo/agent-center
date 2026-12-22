import type { ReactNode } from 'react'
import { ArrowLeftIcon } from 'lucide-react'

import { NewAgentComposer } from '@agent-center/modules/conversations/ui/NewAgentComposer/NewAgentComposer'
import { Button } from '../../../../components/ui/button'

export type NewAgentPaneProps = {
  onStarted: (props: { conversationId: string }) => void
  onCreateFeature?: () => void
  /** Closes the pane when it hands off to feature creation. */
  onLeave?: () => void
  autoFocus?: boolean
  children?: ReactNode
}

/**
 * The rail body for a new agent: a composer that starts a Task by default.
 * Its type dropdown changes the type until the first message creates the
 * conversation, which then opens in place of this pane.
 */
export function NewAgentPane(props: NewAgentPaneProps) {
  return (
    <div className='flex min-h-0 flex-1 flex-col gap-3'>
      <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5'>
        <div className='mt-auto'>
          <NewAgentComposer
            autoFocus={props.autoFocus}
            onStarted={props.onStarted}
            onCreateFeature={
              props.onCreateFeature
                ? () => {
                    props.onLeave?.()
                    props.onCreateFeature?.()
                  }
                : undefined
            }
          />
        </div>
        {props.children}
      </div>
    </div>
  )
}

/** The rail header while the new-agent pane is open. */
export function NewAgentHeader(props: { onBack: () => void }) {
  return (
    <Button
      variant='ghost'
      size='sm'
      className='-ml-2 h-auto min-w-0 max-w-full flex-1 shrink items-center justify-start gap-1.5 px-2 py-1 text-left'
      onClick={props.onBack}
      title='Back to agent conversations'
    >
      <ArrowLeftIcon aria-hidden='true' className='size-4 shrink-0' />
      <span className='sr-only'>Back to agent conversations: </span>
      <span className='max-w-full truncate'>New agent</span>
    </Button>
  )
}
