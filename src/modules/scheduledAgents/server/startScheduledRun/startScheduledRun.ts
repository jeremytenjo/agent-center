import { createAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import type { ScheduledAgentSchedule } from '../../../../schemas/scheduledAgent.schema'
import type { RouteServices } from '../../../../server/api/routeContext/routeContext'
import { recordScheduledRun } from '../../core/scheduledAgentActions/scheduledAgentActions'
import {
  scheduledAgentFolder,
  scheduledAgentMemoryFolder,
} from '../../core/scheduledAgentPaths/scheduledAgentPaths'
import {
  DEFAULT_SCHEDULED_RUN_MESSAGE,
  SCHEDULED_AGENT_TYPE_ID,
} from '../../core/scheduledAgentType/scheduledAgentType'

/** "Nightly deps check · Mon 4 Jan": the agent's name and the day. */
function runTitle(props: { id: string; at: Date }): string {
  const name = props.id.replace(/-/g, ' ')
  const day = props.at.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} · ${day}`.slice(0, 120)
}

/**
 * Starts one run: a new Scheduled conversation in the project checkout whose
 * subject names the agent, with the schedule's first message and its folders.
 * Records it, or the failure.
 */
export async function startScheduledRun(props: {
  root: string
  id: string
  schedule: ScheduledAgentSchedule
  conversationRunner: RouteServices['conversationRunner']
  now: Date
}): Promise<{ conversationId: string }> {
  try {
    const conversation = await createAgentConversation({
      root: props.root,
      input: {
        typeId: SCHEDULED_AGENT_TYPE_ID,
        title: runTitle({ id: props.id, at: props.now }),
        subject: { kind: 'scheduled', agentId: props.id, purpose: 'run' },
      },
    })
    const { folder } = await scheduledAgentFolder(props)
    const memory = scheduledAgentMemoryFolder(props).folder
    await props.conversationRunner.send({
      conversationId: conversation.id,
      message: `${props.schedule.message ?? DEFAULT_SCHEDULED_RUN_MESSAGE}\n\nFolder: ${folder}\nMemory: ${memory}`,
    })
    await recordScheduledRun({
      root: props.root,
      run: {
        agentId: props.id,
        conversationId: conversation.id,
        at: props.now.toISOString(),
        outcome: 'started',
      },
    })
    return { conversationId: conversation.id }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await recordScheduledRun({
      root: props.root,
      run: {
        agentId: props.id,
        at: props.now.toISOString(),
        outcome: 'failed',
        error: message.slice(0, 500),
      },
    }).catch(() => undefined)
    throw error
  }
}
