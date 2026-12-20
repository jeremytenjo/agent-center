import { useSyncExternalStore } from 'react'

const pairedKey = 'agent-center:phone-paired'
const connectionEvent = 'agent-center:phone-connection'
let connected = true

export function rememberPhonePairing(props: { paired: boolean }): void {
  try {
    if (props.paired) localStorage.setItem(pairedKey, '1')
    else localStorage.removeItem(pairedKey)
  } catch {
    /* storage unavailable */
  }
}

export function wasPhonePaired(): boolean {
  try {
    return localStorage.getItem(pairedKey) === '1'
  } catch {
    return false
  }
}

export function setPhoneConnected(props: { value: boolean }): void {
  if (connected === props.value) return
  connected = props.value
  window.dispatchEvent(new Event(connectionEvent))
}

export function usePhoneConnected(): boolean {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener(connectionEvent, listener)
      return () => window.removeEventListener(connectionEvent, listener)
    },
    () => connected,
    () => true,
  )
}

export async function setPhoneBadge(props: { unreadCount: number }): Promise<void> {
  if (!Number.isSafeInteger(props.unreadCount) || props.unreadCount < 0) return
  try {
    if (props.unreadCount === 0 && navigator.clearAppBadge)
      await navigator.clearAppBadge()
    else await navigator.setAppBadge?.(props.unreadCount)
  } catch {
    /* the host may disable badges */
  }
}
