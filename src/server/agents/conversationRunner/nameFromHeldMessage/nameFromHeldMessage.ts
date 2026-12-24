import {
  getAgentConversation,
  updateAgentConversation,
} from '../../../../core/agents/agentConversations/agentConversations'
import { deriveConversationTitle } from '../../../../modules/conversations/core/conversationTitle/conversationTitle'
import { refineConversationTitle } from '../utils/refineConversationTitle'
import type { ConversationRunnerState } from '../conversationRunnerState/conversationRunnerState'

/**
 * Names an untitled conversation from a first message the server is holding
 * (for example while another agent uses the shared checkout), so it does not
 * read as untitled until the message is delivered.
 */
export async function nameFromHeldMessage(
  state: ConversationRunnerState,
  args: {
    conversationId: string
    message: string
    attachments?: { name: string }[]
  },
): Promise<void> {
  const { enqueueSettle } = state
  const props = state.props
  const message = args.message.trim()
  const placeholder = deriveConversationTitle({
    message,
    ...(args.attachments ? { attachments: args.attachments } : {}),
  })
  if (!placeholder) return
  const named = await enqueueSettle(async () => {
    const conversation = await getAgentConversation({
      root: props.root,
      id: args.conversationId,
    })
    if (conversation.title || conversation.messages.some((m) => m.role === 'user'))
      return false
    await updateAgentConversation({
      root: props.root,
      id: args.conversationId,
      input: { title: placeholder },
    })
    return true
  })
  if (named)
    void refineConversationTitle({
      root: props.root,
      conversationId: args.conversationId,
      placeholder,
      message,
      ...(args.attachments ? { attachments: args.attachments } : {}),
      settle: enqueueSettle,
    })
}
