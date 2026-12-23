import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { isAgentCenterError } from '../../../../../core/errors/AgentCenterError'
import { listManagerEvents } from '../../../core/handoffWork/handoffWork'
import {
  noticeEventTypes,
  noticeText,
} from '../../../core/handoffMessages/handoffMessages'
import type { HandoffRuntimePort } from './handoffRuntimePort'

async function readConversation(props: { root: string; conversationId: string }) {
  try {
    return await getAgentConversation({ root: props.root, id: props.conversationId })
  } catch (error) {
    if (isAgentCenterError(error)) return null
    throw error
  }
}

/** Appends compact lifecycle notices to an idle Manager thread under its lock. */
export async function appendManagerNotices(props: {
  root: string
  runtime: HandoffRuntimePort
  managerId: string
}): Promise<void> {
  const { root, runtime, managerId } = props
  const manager = await readConversation({ root, conversationId: managerId })
  if (!manager) return
  await runtime.withConversationLock(managerId, async () => {
    if ((await runtime.inspect(managerId)).busy) return
    const conversation = await readConversation({ root, conversationId: managerId })
    if (!conversation) return
    const after = Math.max(
      0,
      ...conversation.messages.map((message) => {
        const marker = message.handoff as
          | { kind?: string; lastSequence?: number }
          | undefined
        return marker?.kind === 'notices' ? Number(marker.lastSequence ?? 0) : 0
      }),
    )
    const { events, lastSequence } = await listManagerEvents({
      root,
      managerConversationId: managerId,
      afterSequence: after,
      types: noticeEventTypes,
    })
    const items = events.flatMap((event) => {
      const { text } = noticeText({ event })
      if (!text) return []
      const conversationId =
        typeof event.details.conversationId === 'string'
          ? event.details.conversationId
          : event.actor.kind === 'conversation' &&
              event.actor.conversationId !== managerId
            ? event.actor.conversationId
            : undefined
      return [
        {
          type: event.type,
          text,
          initiativeId: event.initiativeId,
          ...(event.handoffId ? { handoffId: event.handoffId } : {}),
          ...(conversationId ? { conversationId } : {}),
        },
      ]
    })
    if (!items.length) return
    await appendAgentConversationMessages({
      root,
      id: managerId,
      messages: [
        {
          role: 'agent',
          text: items.map((item) => `• ${item.text}`).join('\n'),
          handoff: { kind: 'notices', lastSequence, items },
        },
      ],
    })
  })
}
