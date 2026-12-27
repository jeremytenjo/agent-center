import { SectionErrorBoundary } from '../../../../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import type { AgentConversation } from '../../../../../schemas/agentType.schema'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../../scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import {
  ScheduledAgentBar,
  ScheduledRunNote,
} from '../../../../scheduledAgents/ui/ScheduledAgentBar/ScheduledAgentBar'

/**
 * A Scheduled agent's setup conversation shows its schedule; one of its runs
 * links back to it. Every other conversation shows nothing.
 */
export function PaneScheduleStrip(props: { conversation: AgentConversation }) {
  const { conversation } = props
  if (conversation.subject?.kind === 'scheduled')
    return <ScheduledRunNote agentId={conversation.subject.agentId} />
  if (
    conversation.typeId !== SCHEDULED_AGENT_TYPE_ID ||
    !conversation.typeBuiltIn ||
    conversation.subject
  )
    return null
  return (
    <SectionErrorBoundary label='Schedule' resetKey={conversation.id}>
      <ScheduledAgentBar agentId={conversation.id} />
    </SectionErrorBoundary>
  )
}
