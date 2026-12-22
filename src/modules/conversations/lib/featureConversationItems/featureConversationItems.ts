import { conversationItemImage } from '@agent-center/components/ConversationMessage/ConversationMessage'
import type { ConversationItem } from '../useConversation/useConversation'

const threadItemTypes = [
  'userMessage',
  'agentMessage',
  'errorMessage',
  'imageView',
  'imageGeneration',
  'commandExecution',
  'fileChange',
  'mcpToolCall',
  'webSearch',
  'reasoning',
]

/**
 * A feature agent's provider history as thread items: every turn's items
 * that a chat shows, each dated by itself or by its turn.
 */
export function featureConversationItems(props: {
  turns: { items: ConversationItem[] }[]
  hiddenIds?: string[]
}): { items: ConversationItem[] } {
  return {
    items: props.turns
      .flatMap((turn) =>
        turn.items.map((item) => ({
          ...item,
          createdAt:
            item.createdAt ??
            (turn as { createdAt?: string }).createdAt ??
            (turn as { startedAt?: string }).startedAt,
        })),
      )
      .filter(
        (item) =>
          !props.hiddenIds?.includes(item.id) &&
          (threadItemTypes.includes(item.type) || Boolean(conversationItemImage(item))),
      ),
  }
}
