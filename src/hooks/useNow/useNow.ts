import { useSyncExternalStore } from 'react'

const intervalMs = 30_000
let now = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

function readNow(): number {
  return now
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange)
  if (timer === undefined) {
    now = Date.now()
    timer = setInterval(() => {
      now = Date.now()
      listeners.forEach((listener) => listener())
    }, intervalMs)
  }
  return () => {
    listeners.delete(onChange)
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

/**
 * One clock for every relative time in the app. The title bar and the provider
 * settings card subscribe to the same tick, so their reset countdowns always
 * read the same value instead of drifting between independent timers.
 */
export function useNow(): { now: number } {
  return { now: useSyncExternalStore(subscribe, readNow, readNow) }
}
