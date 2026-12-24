import type { AgentConversation } from '../../../../../schemas/agentType.schema'
import { resolveHandoffCapability } from '../../../../../modules/handoffs/server/handoffCapability/handoffCapability'
import { resolveGmailCapability } from '../../../../../modules/personalConnections/server/gmailCapability/gmailCapability'
import { resolveHqCapability } from '../../../../../modules/hq/server/hqCapability/hqCapability'
import { resolveGuideCapability } from '../../../../../modules/agentCenterGuide/server/guideCapability/guideCapability'
import type { AgentMcpServerSpec } from '../../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

export type ConversationCapabilities = {
  servers: AgentMcpServerSpec[]
  guidance: string | null
}

/**
 * Conversation-specific MCP servers and runtime guidance (handoff tools for
 * Managers/implementations, read-only Gmail and HQ tools for Personal Assistant,
 * and the Agent Center guide for project conversations).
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
  const guide = resolveGuideCapability({ root: props.root })
  const servers = [
    ...(handoff.server ? [handoff.server] : []),
    ...(gmail.server ? [gmail.server] : []),
    ...(hq.server ? [hq.server] : []),
    ...(guide.server ? [guide.server] : []),
  ]
  const guidanceParts = [
    handoff.guidance,
    gmail.guidance,
    hq.guidance,
    guide.guidance,
  ].filter(Boolean)
  return {
    capabilities: {
      servers,
      guidance: guidanceParts.length ? guidanceParts.join('\n\n') : null,
    },
  }
}
