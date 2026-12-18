import type { AgentConversation } from '../../../../../schemas/agentType.schema'
import { resolveHandoffCapability } from '../../../../../modules/handoffs/server'
import { resolveGmailCapability } from '../../../../../modules/personalConnections/server'
import type { AgentMcpServerSpec } from '../../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

export type ConversationCapabilities = {
  servers: AgentMcpServerSpec[]
  guidance: string | null
}

/**
 * Conversation-specific MCP servers and runtime guidance (handoff tools for
 * Managers/implementations, read-only Gmail tools for Personal Assistant).
 */
export async function resolveConversationCapabilities(props: {
  root: string
  conversation: AgentConversation
}): Promise<{ capabilities: ConversationCapabilities }> {
  const [{ capability: handoff }, gmail] = await Promise.all([
    resolveHandoffCapability(props),
    resolveGmailCapability(props),
  ])
  const servers = [
    ...(handoff.server ? [handoff.server] : []),
    ...(gmail.server ? [gmail.server] : []),
  ]
  const guidanceParts = [handoff.guidance, gmail.guidance].filter(Boolean)
  return {
    capabilities: {
      servers,
      guidance: guidanceParts.length ? guidanceParts.join('\n\n') : null,
    },
  }
}
