import type { ReactNode } from 'react'

import { NewAgentComposer } from '../../../../modules/conversations/ui/NewAgentComposer/NewAgentComposer'
import { BackTitleButton } from '../../../../components/ui/BackTitleButton/BackTitleButton'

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
    <BackTitleButton
      backLabel='Back to agent conversations'
      title='New agent'
      className='flex-1 shrink'
      onBack={props.onBack}
    />
  )
}
