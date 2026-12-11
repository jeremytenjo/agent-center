import { openAgentRail } from '../../hooks/useAgentRailOpen/useAgentRailOpen'
import { writeAgentCenterParams, writeAgentConversationParam } from '../agentFeatureUrl'

/** Opens a conversation in the agents rail through the existing `#/?conversation=<id>` route. */
export function openConversation(props: { conversationId: string }): void {
  writeAgentCenterParams({ featureId: null, agentId: null }, { replace: true })
  writeAgentConversationParam({ conversationId: props.conversationId })
  openAgentRail()
}
