import { CONTENT_AGENT_TYPE_ID } from '../../../../../../schemas/agentType.schema'
import { apiPost } from '../../../../../../utils/api/api/api'
import { openConversation } from '../../../../../conversations/lib/openConversation/openConversation'
import type { PlannedSend } from '../../../../core/publishing/plannedSends/plannedSends'

/** Builds the first prompt for a new agent conversation that fixes a blocked planned send. */
export function fixPlannedSendPrompt(props: {
  send: PlannedSend
  problem: string
}): string {
  const { send, problem } = props
  const target = send.account
    ? `${send.destinationLabel} (${send.destination}, ${send.account.displayName})`
    : `${send.destinationLabel} (${send.destination})`
  return [
    `Fix the blocked planned send for the post "${send.title}" (id: ${send.contentId}).`,
    '',
    `- Destination: ${target}`,
    `- Planned time: ${send.scheduledAt}${send.timeZone ? ` (${send.timeZone})` : ''}`,
    `- Problem: ${problem}`,
    '',
    "Inspect the post's index.md and current publication status, diagnose why this planned send could not be scheduled, and fix it (for example by publishing now, rescheduling to a valid future time, or cleaning up stale schedule entries).",
  ].join('\n')
}

/**
 * Starts a new Content Agent conversation pre-prompted with the blocked send's
 * details, sends the kickoff message, and opens the conversation in the rail.
 */
export async function startFixPlannedSendAgent(props: {
  send: PlannedSend
  problem: string
}): Promise<{ conversationId: string }> {
  const rawTitle = `Fix schedule: ${props.send.title}`
  const title = rawTitle.length > 120 ? rawTitle.slice(0, 119).trimEnd() + '…' : rawTitle
  const { conversation } = await apiPost<{ conversation: { id: string } }>({
    path: '/api/agent-conversations',
    body: {
      typeId: CONTENT_AGENT_TYPE_ID,
      title,
    },
  })
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(conversation.id)}/messages`,
    body: { message: fixPlannedSendPrompt(props) },
  })
  openConversation({ conversationId: conversation.id })
  return { conversationId: conversation.id }
}
