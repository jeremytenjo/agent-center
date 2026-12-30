import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import {
  scheduledAgentListSchema,
  scheduledAgentTaskSchema,
  type ScheduledAgentView,
} from '../../../../schemas/scheduledAgent.schema'

const EVENTS = { types: ['scheduled-agents-changed', 'agent-conversations-changed'] }

/** Every Scheduled agent in the project, for the Scheduled tab. */
export function useScheduledAgents(): {
  agents: ScheduledAgentView[] | null
  error: string | null
} {
  const resource = useApiResource({
    path: '/api/scheduled-agents',
    events: EVENTS,
    schema: scheduledAgentListSchema,
  })
  return { agents: resource.data?.agents ?? null, error: resource.error }
}

/** A Scheduled agent's TASK.md: the prompt each run follows. */
export function useScheduledAgentTask(props: { agentId: string }): {
  task: string | null
  loaded: boolean
  error: string | null
} {
  const resource = useApiResource({
    path: `/api/scheduled-agents/${props.agentId}/task`,
    events: EVENTS,
    schema: scheduledAgentTaskSchema,
  })
  return {
    task: resource.data?.task ?? null,
    loaded: resource.data !== null,
    error: resource.error,
  }
}
