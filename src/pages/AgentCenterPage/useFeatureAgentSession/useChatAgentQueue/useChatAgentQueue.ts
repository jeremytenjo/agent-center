import { useConversationQueue } from '../../../../modules/conversations/lib/useConversationQueue/useConversationQueue'
import { useServerMessageQueue } from '../../../../modules/conversations/lib/useServerMessageQueue/useServerMessageQueue'
import { useAdoptLocalQueue } from '../../../../modules/conversations/lib/useAdoptLocalQueue/useAdoptLocalQueue'
import type { Conversation } from '../../../../modules/conversations/lib/useConversation/useConversation'

/**
 * A feature chat agent's server message queue. Task runs have none. Queues
 * this browser saved before queueing moved to the server are handed over once.
 */
export function useChatAgentQueue(props: {
  featureId: string | null
  /** The selected chat agent; null for a task run. */
  agentId: string | null
  conversation: Conversation | undefined
  refresh: () => unknown
}) {
  const base =
    props.featureId && props.agentId
      ? `/api/features/${encodeURIComponent(props.featureId)}/chat-agents/${encodeURIComponent(props.agentId)}`
      : null
  const localQueue = useConversationQueue({
    queueKey:
      props.featureId && props.agentId
        ? `ac:agent-queue:${props.featureId}:${props.agentId}`
        : null,
  })
  const messageQueue = useServerMessageQueue({
    queuePath: base
      ? (suffix = '', query) => `${base}/queue${suffix}${query ? `?${query}` : ''}`
      : null,
    view: props.conversation?.messageQueue,
    refresh: props.refresh,
  })
  useAdoptLocalQueue({
    local: localQueue,
    ready: Boolean(base && props.conversation),
    canSendFirst: false,
    send: async () => false,
    enqueue: messageQueue.enqueue,
  })
  return { messageQueue, error: messageQueue.error ?? localQueue.error }
}
