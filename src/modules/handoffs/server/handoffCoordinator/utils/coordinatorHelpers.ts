import type { AgentConversation } from '../../../../../schemas/agentType.schema'
import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { isAgentCenterError } from '../../../../../core/errors/AgentCenterError'

export const MAX_DELIVERY_ATTEMPTS = 3

/** Raised while another living process may own an implementation turn; cleared once it does not. */
export const UNCERTAIN_OWNERSHIP_REASON =
  'Agent Center cannot confirm which process owns the implementation turn. It will not settle or repeat the turn until ownership is clear; check the implementation conversation.'

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export async function readConversation(props: {
  root: string
  conversationId: string
}): Promise<AgentConversation | null> {
  try {
    return await getAgentConversation({ root: props.root, id: props.conversationId })
  } catch (error) {
    if (isAgentCenterError(error)) return null
    throw error
  }
}
