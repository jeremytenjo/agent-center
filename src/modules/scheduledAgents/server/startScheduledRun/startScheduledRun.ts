import {
  createAgentConversation,
  getAgentConversation,
} from '../../../../core/agents/agentConversations/agentConversations'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type { AgentConversation } from '../../../../schemas/agentType.schema'
import type { ScheduledAgentSchedule } from '../../../../schemas/scheduledAgent.schema'
import type { RouteServices } from '../../../../server/api/routeContext/routeContext'
import { recordScheduledRun } from '../../core/scheduledAgentActions/scheduledAgentActions'
import { scheduledAgentFolder } from '../../core/scheduledAgentPaths/scheduledAgentPaths'
import {
  DEFAULT_SCHEDULED_RUN_MESSAGE,
  SCHEDULED_AGENT_TYPE_ID,
} from '../../core/scheduledAgentType/scheduledAgentType'

/**
 * The Scheduled agent's setup conversation, which names it. Anything else is
 * refused, so a caller can't schedule runs under another conversation's id.
 */
export async function readScheduledAgentConversation(props: {
  root: string
  id: string
}): Promise<{ conversation: AgentConversation }> {
  const conversation = await getAgentConversation(props).catch(() => null)
  if (
    !conversation ||
    conversation.typeId !== SCHEDULED_AGENT_TYPE_ID ||
    conversation.typeBuiltIn !== true ||
    conversation.subject
  )
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'There is no Scheduled agent with that id in this project.',
    })
  return { conversation }
}

/** "Morning standup · Mon 4 Jan": the setup conversation's title and the day. */
function runTitle(props: { conversation: AgentConversation; at: Date }): string {
  const day = props.at.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  return `${props.conversation.title ?? 'Scheduled'} · ${day}`.slice(0, 120)
}

/**
 * Starts one run: a new Scheduled conversation in the project checkout whose
 * subject names the agent, with the schedule's first message. Records it,
 * or the failure.
 */
export async function startScheduledRun(props: {
  root: string
  id: string
  schedule?: ScheduledAgentSchedule
  conversationRunner: RouteServices['conversationRunner']
  now: Date
}): Promise<{ conversationId: string }> {
  try {
    const { conversation: setup } = await readScheduledAgentConversation(props)
    const conversation = await createAgentConversation({
      root: props.root,
      input: {
        typeId: SCHEDULED_AGENT_TYPE_ID,
        title: runTitle({ conversation: setup, at: props.now }),
        subject: { kind: 'scheduled', agentId: props.id, purpose: 'run' },
      },
    })
    const { folder } = scheduledAgentFolder(props)
    await props.conversationRunner.send({
      conversationId: conversation.id,
      message: `${props.schedule?.message ?? DEFAULT_SCHEDULED_RUN_MESSAGE}\n\nFolder: ${folder}`,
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
