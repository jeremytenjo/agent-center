import useSWR from 'swr'

import {
  IDLE_CONVERSATION_POLL_MS,
  LIVE_CONVERSATION_POLL_MS,
  useRefetchOnApiEvents,
} from '../../../../../../utils/api/useRefetchOnApiEvents/useRefetchOnApiEvents'
import { apiGet } from '../../../../../../utils/api/api/api'

/** What decides whether a conversation is live enough to poll fast. */
type LiveState = {
  busy: boolean
  approval?: unknown
  question?: unknown
  conversation?: { workingSince?: string }
  messageQueue?: { messages: unknown[]; paused: unknown }
}

const CONVERSATION_EVENTS = ['agent-conversations-changed'] as const

/**
 * A conversation's inspection. It polls fast only while the agent works, waits
 * on the person, or a sent message has not started yet (`pending`); otherwise
 * conversation change events refetch it, with a slow fallback poll.
 */
export function useConversationInspection<T extends LiveState>(props: {
  path: string
  pending: boolean
}) {
  const inspection = useSWR<T>(props.path, (path: string) => apiGet<T>({ path }), {
    refreshInterval: (data) =>
      !data ||
      data.busy ||
      data.approval ||
      data.question ||
      data.conversation?.workingSince ||
      // The server sends a queued message within moments of the agent going idle.
      (data.messageQueue?.messages.length && !data.messageQueue.paused) ||
      props.pending
        ? LIVE_CONVERSATION_POLL_MS
        : IDLE_CONVERSATION_POLL_MS,
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  })
  useRefetchOnApiEvents({
    types: CONVERSATION_EVENTS,
    refetch: () => inspection.mutate(),
  })
  return inspection
}
