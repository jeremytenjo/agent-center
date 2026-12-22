import { afterEach, expect, test, vi } from 'vitest'

import {
  API_EVENTS_CLOSE_GRACE_MS,
  subscribeApiEvents,
} from '../../src/utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'

/** Counts the EventSource connections the page opens and closes. */
function stubEventSource() {
  const opened: { close: ReturnType<typeof vi.fn> }[] = []
  class FakeEventSource {
    static OPEN = 1
    readyState = 1
    onmessage: ((message: MessageEvent) => void) | null = null
    close = vi.fn()
    constructor() {
      opened.push(this)
    }
  }
  vi.stubGlobal('EventSource', FakeEventSource)
  return { opened }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a route change that remounts every subscriber keeps one connection', () => {
  vi.useFakeTimers()
  const { opened } = stubEventSource()
  const first = subscribeApiEvents({ listener: () => undefined })
  // The old page unmounts its only subscriber; the new page mounts at once.
  first.unsubscribe()
  const second = subscribeApiEvents({ listener: () => undefined })
  vi.advanceTimersByTime(API_EVENTS_CLOSE_GRACE_MS * 2)
  expect(opened).toHaveLength(1)
  expect(opened[0].close).not.toHaveBeenCalled()
  second.unsubscribe()
  vi.advanceTimersByTime(API_EVENTS_CLOSE_GRACE_MS)
  expect(opened[0].close).toHaveBeenCalledTimes(1)
})

test('the connection closes once nobody listens, and a later subscriber opens a new one', () => {
  vi.useFakeTimers()
  const { opened } = stubEventSource()
  const only = subscribeApiEvents({ listener: () => undefined })
  only.unsubscribe()
  // A repeated unsubscribe is harmless.
  only.unsubscribe()
  vi.advanceTimersByTime(API_EVENTS_CLOSE_GRACE_MS)
  expect(opened[0].close).toHaveBeenCalledTimes(1)
  const later = subscribeApiEvents({ listener: () => undefined })
  expect(opened).toHaveLength(2)
  later.unsubscribe()
  vi.advanceTimersByTime(API_EVENTS_CLOSE_GRACE_MS)
})
