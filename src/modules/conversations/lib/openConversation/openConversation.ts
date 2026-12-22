import { openAgentRail } from '../useAgentRailOpen/useAgentRailOpen'
import {
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'

/** Opens a conversation in the agents rail through the existing `#/?conversation=<id>` route. */
export function openConversation(props: { conversationId: string }): void {
  writeAgentCenterParams({ featureId: null, agentId: null }, { replace: true })
  writeAgentConversationParam({ conversationId: props.conversationId })
  openAgentRail()
}
