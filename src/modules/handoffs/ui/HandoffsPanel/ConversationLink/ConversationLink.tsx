import { ArrowUpRightIcon } from 'lucide-react'

import { openConversation } from '@agent-center/modules/conversations/lib/openConversation/openConversation'
import type { HandoffConversationRef } from '@agent-center/schemas/handoffView.schema'
import { cn } from 'cn'
import { Button } from '@agent-center/components/ui/button'

/**
 * Opens a conversation a handoff record refers to. A deleted conversation is
 * named but cannot be opened; an archived one is marked and still opens.
 */
export function ConversationLink(props: {
  conversation: HandoffConversationRef | null | undefined
  /** Shown before the title, for example "Open Manager". */
  label?: string
  className?: string
}) {
  const { conversation } = props
  if (!conversation)
    return <span className='text-muted-foreground'>Not assigned yet</span>
  const title = `${conversation.title}${conversation.archived ? ' (archived)' : ''}`
  if (!conversation.exists)
    return (
      <span
        className='truncate text-muted-foreground'
        title='This conversation was deleted.'
      >
        {props.label ? `${props.label}: ` : ''}Deleted conversation
      </span>
    )
  return (
    <Button
      type='button'
      variant='link'
      size='sm'
      className={cn('h-auto min-w-0 max-w-full gap-0.5 p-0 text-[11px]', props.className)}
      title={title}
      onClick={(event) => {
        event.stopPropagation()
        openConversation({ conversationId: conversation.id })
      }}
    >
      <span className='truncate'>{props.label ?? title}</span>
      <ArrowUpRightIcon aria-hidden className='size-3 shrink-0' />
    </Button>
  )
}
