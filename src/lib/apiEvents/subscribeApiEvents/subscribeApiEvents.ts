import { apiUrl } from '../../../utils/api'
import type { ApiEvent } from '../matchesApiEvent/matchesApiEvent'

type Listener = (event: ApiEvent) => void

type Shared = {
  source: EventSource
  listeners: Set<Listener>
  connectedBefore: boolean
  /** Pending close after the last listener left; a new listener cancels it. */
  closeTimer: ReturnType<typeof setTimeout> | null
}

/**
 * How long the stream stays open after its last listener leaves. A route
 * change unmounts every subscriber for a moment before the next page mounts
 * its own; closing at once would drop the connection, open a second one,
 * and lose any event sent in between.
 */
export const API_EVENTS_CLOSE_GRACE_MS = 1_000

let shared: Shared | null = null

/** Delivered to listeners when the stream reconnects, since events may have been missed. */
export const API_EVENTS_RECONNECTED = 'reconnected'

function open(): Shared {
  const source = new EventSource(apiUrl('/api/events'))
  const next: Shared = {
    source,
    listeners: new Set(),
    connectedBefore: false,
    closeTimer: null,
  }
  source.onmessage = (message) => {
    let event: ApiEvent
    try {
      event = JSON.parse(String(message.data)) as ApiEvent
    } catch {
      return
    }
    if (typeof event?.type !== 'string') return
    if (event.type === 'connected') {
      // The first connection carries no news; a later one means the stream dropped.
      if (!next.connectedBefore) {
        next.connectedBefore = true
        return
      }
      event = { ...event, type: API_EVENTS_RECONNECTED }
    }
    ;[...next.listeners].forEach((listener) => listener(event))
  }
  return next
}

/**
 * Listens to `/api/events` over one EventSource shared by the whole page,
 * instead of one connection per component. The connection closes shortly
 * after the last listener leaves (see `API_EVENTS_CLOSE_GRACE_MS`).
 */
export function subscribeApiEvents(props: { listener: Listener }): {
  unsubscribe: () => void
  /** Whether the shared stream is currently open. */
  connected: () => boolean
} {
  shared ??= open()
  const current = shared
  if (current.closeTimer) clearTimeout(current.closeTimer)
  current.closeTimer = null
  current.listeners.add(props.listener)
  let subscribed = true
  return {
    connected: () => current.source.readyState === EventSource.OPEN,
    unsubscribe: () => {
      if (!subscribed) return
      subscribed = false
      current.listeners.delete(props.listener)
      if (current.listeners.size > 0 || shared !== current) return
      if (current.closeTimer) clearTimeout(current.closeTimer)
      current.closeTimer = setTimeout(() => {
        current.closeTimer = null
        if (current.listeners.size > 0 || shared !== current) return
        current.source.close()
        shared = null
      }, API_EVENTS_CLOSE_GRACE_MS)
    },
  }
}
