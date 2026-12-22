import { MessageCircleMoreIcon } from 'lucide-react'
import type { AgentConversationSummary } from '../../../../../core/agents/agentConversations/agentConversations'
import { cn } from '../../../../../lib/utils'

export type PostChats = Record<
  string,
  Pick<AgentConversationSummary, 'unread' | 'workingSince'> | undefined
>

/** Marks a post whose Content Agent chat is working or has unread replies. */
export function PostChatMarker(props: { chat: PostChats[string] }) {
  if (!props.chat) return null
  const label = props.chat.workingSince
    ? 'Content Agent is working'
    : props.chat.unread
      ? 'Unread Content Agent reply'
      : 'Has a Content Agent chat'
  return (
    <span
      role='img'
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center text-muted-foreground',
        (props.chat.unread || props.chat.workingSince) && 'text-primary',
      )}
    >
      <MessageCircleMoreIcon
        className={cn('size-3.5', props.chat.workingSince && 'motion-safe:animate-pulse')}
      />
    </span>
  )
}
