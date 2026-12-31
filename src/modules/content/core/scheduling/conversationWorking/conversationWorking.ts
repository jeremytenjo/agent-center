import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'

/**
 * Whether a scheduled run's conversation is still working: its turn has not
 * ended and it started less than `maxMs` ago, so a crashed run that never
 * cleared its working state stops holding up the queue. A conversation that
 * cannot be read is not working.
 */
export async function conversationWorking(props: {
  root: string
  conversationId: string
  startedAt: string
  now: Date
  maxMs: number
}): Promise<boolean> {
  if (props.now.getTime() - Date.parse(props.startedAt) > props.maxMs) return false
  const conversation = await getAgentConversation({
    root: props.root,
    id: props.conversationId,
  }).catch(() => null)
  return Boolean(conversation?.workingSince)
}
