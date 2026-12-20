import { useEffect, useState } from 'react'

const preferenceKey = 'agent-center:phone-keep-awake'
export function readPhoneWakeLock(): boolean {
  try {
    return localStorage.getItem(preferenceKey) === '1'
  } catch {
    return false
  }
}
export function savePhoneWakeLock(props: { enabled: boolean }): void {
  try {
    localStorage.setItem(preferenceKey, props.enabled ? '1' : '0')
  } catch {
    /* private browsing */
  }
  window.dispatchEvent(new Event('phone-wake-lock-change'))
}

/** Hold the screen awake only while the person is viewing a chat. */
export function usePhoneWakeLock(props: { chatOpen: boolean }): void {
  const [enabled, setEnabled] = useState(readPhoneWakeLock)
  useEffect(() => {
    const sync = () => setEnabled(readPhoneWakeLock())
    window.addEventListener('phone-wake-lock-change', sync)
    return () => window.removeEventListener('phone-wake-lock-change', sync)
  }, [])
  useEffect(() => {
    if (!props.chatOpen || !enabled || !navigator.wakeLock) return
    let lock: WakeLockSentinel | null = null
    let disposed = false
    let requesting = false
    const sync = async () => {
      if (
        document.visibilityState !== 'visible' ||
        requesting ||
        (lock && !lock.released)
      )
        return
      requesting = true
      try {
        const next = await navigator.wakeLock.request('screen')
        if (disposed || document.visibilityState !== 'visible') await next.release()
        else lock = next
      } catch {
        /* power-saving settings or unsupported contexts */
      } finally {
        requesting = false
      }
    }
    void sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', sync)
      void lock?.release().catch(() => undefined)
    }
  }, [props.chatOpen, enabled])
}
