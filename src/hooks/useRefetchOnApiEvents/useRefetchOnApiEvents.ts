import { useEffect, useRef } from 'react'

import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../lib/apiEvents/subscribeApiEvents/subscribeApiEvents'

/** How often a conversation refreshes while its agent works or waits on the person. */
export const LIVE_CONVERSATION_POLL_MS = 1_500
/**
 * The fallback while it is idle: change events (`/api/events`) refetch it at
 * once, so the poll only covers a dropped event stream.
 */
export const IDLE_CONVERSATION_POLL_MS = 15_000

/** Calls `refetch` when the server reports one of `types`, or the event stream reconnects. */
export function useRefetchOnApiEvents(props: {
  types: readonly string[]
  refetch: () => unknown
}): void {
  const refetch = useRef(props.refetch)
  refetch.current = props.refetch
  const key = props.types.join(',')
  useEffect(() => {
    const types = key.split(',')
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (event.type === API_EVENTS_RECONNECTED || types.includes(event.type))
          void refetch.current()
      },
    })
    return () => subscription.unsubscribe()
  }, [key])
}
