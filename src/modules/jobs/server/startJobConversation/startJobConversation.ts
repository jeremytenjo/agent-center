import { createAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import {
  PERSONAL_ASSISTANT_TYPE_ID,
  type AgentConversation,
} from '../../../../schemas/agentType.schema'
import type { RouteServices } from '../../../../server/api/routeContext/routeContext'

/**
 * Starts a Personal Assistant conversation and sends its first message, which
 * starts the assistant's turn. Runs in the global workspace (never an agent
 * worktree) so it can write the job's work folder.
 */
export async function startJobConversation(props: {
  root: string
  conversationRunner: RouteServices['conversationRunner']
  title: string
  message: string
  subject?: Extract<AgentConversation['subject'], { kind: 'job' }>
}): Promise<{ conversationId: string }> {
  const conversation = await createAgentConversation({
    root: props.root,
    input: {
      typeId: PERSONAL_ASSISTANT_TYPE_ID,
      title: props.title.slice(0, 120),
      ...(props.subject ? { subject: props.subject } : {}),
    },
  })
  await props.conversationRunner.send({
    conversationId: conversation.id,
    message: props.message,
  })
  return { conversationId: conversation.id }
}
