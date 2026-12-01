import type { ApiEvent } from '../matchesApiEvent/matchesApiEvent'

type Listener = (event: ApiEvent) => void

type Shared = {
  source: EventSource
  listeners: Set<Listener>
  connectedBefore: boolean
}

let shared: Shared | null = null

/** Delivered to listeners when the stream reconnects, since events may have been missed. */
export const API_EVENTS_RECONNECTED = 'reconnected'

function open(): Shared {
  const source = new EventSource('/api/events')
  const next: Shared = { source, listeners: new Set(), connectedBefore: false }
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
 * instead of one connection per component. The connection closes when the
 * last listener leaves.
 */
export function subscribeApiEvents(props: { listener: Listener }): {
  unsubscribe: () => void
  /** Whether the shared stream is currently open. */
  connected: () => boolean
} {
  shared ??= open()
  const current = shared
  current.listeners.add(props.listener)
  return {
    connected: () => current.source.readyState === EventSource.OPEN,
    unsubscribe: () => {
      current.listeners.delete(props.listener)
      if (current.listeners.size > 0 || shared !== current) return
      current.source.close()
      shared = null
    },
  }
}
