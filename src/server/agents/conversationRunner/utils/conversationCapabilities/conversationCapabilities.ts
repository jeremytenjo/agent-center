import type { AgentConversation } from '../../../../../schemas/agentType.schema'
import { resolveHandoffCapability } from '../../../../../modules/handoffs/server/handoffCapability/handoffCapability'
import { resolveGmailCapability } from '../../../../../modules/personalConnections/server/gmailCapability/gmailCapability'
import { resolveHqCapability } from '../../../../../modules/hq/server/hqCapability/hqCapability'
import type { AgentMcpServerSpec } from '../../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

export type ConversationCapabilities = {
  servers: AgentMcpServerSpec[]
  guidance: string | null
}

/**
 * Conversation-specific MCP servers and runtime guidance (handoff tools for
 * Managers/implementations, read-only Gmail and HQ tools for Personal Assistant).
 */
export async function resolveConversationCapabilities(props: {
  root: string
  conversation: AgentConversation
}): Promise<{ capabilities: ConversationCapabilities }> {
  const [{ capability: handoff }, gmail, hq] = await Promise.all([
    resolveHandoffCapability(props),
    resolveGmailCapability(props),
    resolveHqCapability(props),
  ])
  const servers = [
    ...(handoff.server ? [handoff.server] : []),
    ...(gmail.server ? [gmail.server] : []),
    ...(hq.server ? [hq.server] : []),
  ]
  const guidanceParts = [handoff.guidance, gmail.guidance, hq.guidance].filter(Boolean)
  return {
    capabilities: {
      servers,
      guidance: guidanceParts.length ? guidanceParts.join('\n\n') : null,
    },
  }
}
