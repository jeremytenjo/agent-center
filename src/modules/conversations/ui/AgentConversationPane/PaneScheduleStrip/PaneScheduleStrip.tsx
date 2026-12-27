import { SectionErrorBoundary } from '../../../../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import type { AgentConversation } from '../../../../../schemas/agentType.schema'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../../scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import { useScheduledAgentSetup } from '../../../../scheduledAgents/lib/useScheduledAgent/useScheduledAgent'
import {
  ScheduledAgentBar,
  ScheduleWaiting,
} from '../../../../scheduledAgents/ui/ScheduledAgentBar/ScheduledAgentBar'

/** A setup conversation shows its agent's schedule once it has named the agent. */
function SetupStrip(props: { conversationId: string }) {
  const { agentId, loaded } = useScheduledAgentSetup(props)
  if (!loaded) return null
  return agentId ? <ScheduledAgentBar agentId={agentId} /> : <ScheduleWaiting />
}

/**
 * Scheduled conversations show their agent's schedule: a setup conversation
 * through the agent it named, a run through its subject. Every other
 * conversation shows nothing.
 */
export function PaneScheduleStrip(props: { conversation: AgentConversation }) {
  const { conversation } = props
  const strip =
    conversation.subject?.kind === 'scheduled' ? (
      <ScheduledAgentBar
        agentId={conversation.subject.agentId}
        conversationId={conversation.id}
      />
    ) : conversation.typeId === SCHEDULED_AGENT_TYPE_ID &&
      conversation.typeBuiltIn &&
      !conversation.subject ? (
      <SetupStrip conversationId={conversation.id} />
    ) : null
  if (!strip) return null
  return (
    <SectionErrorBoundary label='Schedule' resetKey={conversation.id}>
      {strip}
    </SectionErrorBoundary>
  )
}
