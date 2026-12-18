import { createAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import {
  RECIPE_AGENT_TYPE_ID,
  type AgentConversation,
} from '../../../../schemas/agentType.schema'
import type { RouteServices } from '../../../../server/api/routeContext/routeContext'

/**
 * Starts a Recipe Agent conversation and sends its first message, which
 * starts the agent's turn. It runs at the project root (never an agent
 * worktree) so it can write the recipe's work folder.
 */
export async function startRecipeConversation(props: {
  root: string
  conversationRunner: RouteServices['conversationRunner']
  title: string
  message: string
  subject?: Extract<AgentConversation['subject'], { kind: 'recipe' }>
}): Promise<{ conversationId: string }> {
  const conversation = await createAgentConversation({
    root: props.root,
    input: {
      typeId: RECIPE_AGENT_TYPE_ID,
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
