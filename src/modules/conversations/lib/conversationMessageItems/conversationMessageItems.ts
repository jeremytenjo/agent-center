import type { ConversationItem } from '../useConversation/useConversation'
import { handoffProvenance } from '@agent-center/modules/handoffs/lib/handoffProvenance/handoffProvenance'
import { isProviderSetupMessage } from '@agent-center/modules/projectSetup/lib/projectSetup/projectSetup'
import type { AgentConversationMessage } from '@agent-center/schemas/agentType.schema'

/**
 * A conversation's stored messages as thread items: each message, its
 * handoff provenance, and the turn's changes card right after the response
 * that ended it. The project setup thread hides its provider setup messages.
 */
export function conversationMessageItems(props: {
  messages: AgentConversationMessage[]
  isProjectSetup: boolean
}): { items: ConversationItem[] } {
  return {
    items: props.messages
      .filter((message) => !props.isProjectSetup || !isProviderSetupMessage(message))
      .flatMap((message): ConversationItem[] => {
        const { provenance } = handoffProvenance({ marker: message.handoff })
        return [
          {
            id: message.id,
            type:
              message.role === 'user'
                ? 'userMessage'
                : message.role === 'agent'
                  ? 'agentMessage'
                  : 'errorMessage',
            text: message.text,
            ...(message.ctas?.length ? { ctas: message.ctas } : {}),
            ...(message.answers?.length ? { answers: message.answers } : {}),
            ...(provenance ? { provenance, handoff: message.handoff } : {}),
            createdAt: message.createdAt,
          },
          ...(message.changes?.length
            ? [
                {
                  id: `${message.id}-changes`,
                  type: 'fileChange',
                  status: 'completed',
                  changes: message.changes,
                } as ConversationItem,
              ]
            : []),
        ]
      }),
  }
}
