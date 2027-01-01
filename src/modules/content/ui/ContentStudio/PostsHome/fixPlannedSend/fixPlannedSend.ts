import { CONTENT_AGENT_TYPE_ID } from '../../../../../../schemas/agentType.schema'
import { apiPost } from '../../../../../../utils/api/api/api'
import { openConversation } from '../../../../../conversations/lib/openConversation/openConversation'
import type { PlannedSend } from '../../../../core/publishing/plannedSends/plannedSends'

/** A planned send that could not be scheduled, and why. */
export type BlockedPlannedSend = { send: PlannedSend; problem: string }

function describeBlockedSend(props: BlockedPlannedSend): string {
  const { send, problem } = props
  const target = send.account
    ? `${send.destinationLabel} (${send.destination}, ${send.account.displayName})`
    : `${send.destinationLabel} (${send.destination})`
  return [
    `- Post "${send.title}" (id: ${send.contentId})`,
    `  - Destination: ${target}`,
    `  - Planned time: ${send.scheduledAt}${send.timeZone ? ` (${send.timeZone})` : ''}`,
    `  - Problem: ${problem}`,
  ].join('\n')
}

/** Builds the first prompt for one agent conversation that fixes every blocked planned send. */
export function fixPlannedSendsPrompt(props: { blocked: BlockedPlannedSend[] }): string {
  const count = props.blocked.length
  return [
    `Fix ${count === 1 ? 'the blocked planned send' : `all ${count} blocked planned sends`} in this project's posts.`,
    '',
    ...props.blocked.map((item) => describeBlockedSend(item)),
    '',
    "For each one, inspect the post's index.md and current publication status, diagnose why the planned send could not be scheduled, and fix it (for example by publishing now, rescheduling to a valid future time, or cleaning up stale schedule entries).",
  ].join('\n')
}

/**
 * Starts one Content Agent conversation pre-prompted with every blocked send,
 * sends the kickoff message, and opens the conversation in the rail.
 */
export async function startFixPlannedSendsAgent(props: {
  blocked: BlockedPlannedSend[]
}): Promise<{ conversationId: string }> {
  const count = props.blocked.length
  const title =
    count === 1
      ? truncateTitle(`Fix schedule: ${props.blocked[0]!.send.title}`)
      : `Fix ${count} blocked scheduled sends`
  const { conversation } = await apiPost<{ conversation: { id: string } }>({
    path: '/api/agent-conversations',
    body: { typeId: CONTENT_AGENT_TYPE_ID, title },
  })
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(conversation.id)}/messages`,
    body: { message: fixPlannedSendsPrompt(props) },
  })
  openConversation({ conversationId: conversation.id })
  return { conversationId: conversation.id }
}

function truncateTitle(title: string): string {
  return title.length > 120 ? title.slice(0, 119).trimEnd() + '…' : title
}
