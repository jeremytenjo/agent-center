import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'

import { GlassButton, GlassCard } from '../../../../../vendor/liquid-glass'
import {
  readPushState,
  removePushSubscription,
  savePushSubscription,
} from '../gatewayApi/gatewayApi'

type State =
  | { name: 'loading' }
  | { name: 'install' }
  | { name: 'unsupported' }
  | { name: 'blocked' }
  | { name: 'off' }
  | { name: 'on' }

const standalone = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

const isAppleMobile = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent)

/** The VAPID key as the bytes `PushManager.subscribe` expects. */
const keyBytes = (base64Url: string): Uint8Array<ArrayBuffer> => {
  const base64 = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const raw = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  raw.split('').forEach((character, index) => {
    bytes[index] = character.charCodeAt(0)
  })
  return bytes
}

async function currentState(): Promise<State> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window))
    return isAppleMobile() && !standalone()
      ? { name: 'install' }
      : { name: 'unsupported' }
  if (Notification.permission === 'denied') return { name: 'blocked' }
  const registration = await navigator.serviceWorker.ready
  const [local, server] = await Promise.all([
    registration.pushManager.getSubscription(),
    readPushState(),
  ])
  return local && server.subscribed ? { name: 'on' } : { name: 'off' }
}

/**
 * Turns this phone's notifications on or off: an agent that finishes, stops
 * with an error, or waits for an approval or an answer. On iPhone this works
 * only in the app added to the Home Screen.
 */
export function PhoneNotifications() {
  const [state, setState] = useState<State>({ name: 'loading' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void currentState()
      .then(setState)
      .catch((reason: unknown) => {
        setState({ name: 'off' })
        setError(reason instanceof Error ? reason.message : String(reason))
      })
  }, [])

  const turnOn = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      // Asked first, while the tap still counts as the person's gesture.
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setState(permission === 'denied' ? { name: 'blocked' } : { name: 'off' })
        return
      }
      const registration = await navigator.serviceWorker.ready
      const { publicKey } = await readPushState()
      const existing = await registration.pushManager.getSubscription()
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(publicKey),
        }))
      await savePushSubscription({ subscription: subscription.toJSON() })
      setState({ name: 'on' })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await removePushSubscription()
      const registration = await navigator.serviceWorker.ready
      await (await registration.pushManager.getSubscription())?.unsubscribe()
      setState({ name: 'off' })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  if (state.name === 'loading' || state.name === 'unsupported') return null
  return (
    <GlassCard
      aria-label='Notifications'
      className='flex flex-col gap-2 rounded-2xl px-4 py-3'
    >
      <div className='flex items-center gap-3'>
        {state.name === 'on' ? (
          <Bell className='size-4 shrink-0 text-muted-foreground' />
        ) : (
          <BellOff className='size-4 shrink-0 text-muted-foreground' />
        )}
        <span className='min-w-0 flex-1 text-sm text-pretty'>
          {state.name === 'on'
            ? 'Notifications are on'
            : state.name === 'install'
              ? 'Add Agent Center to your Home Screen to get notifications'
              : state.name === 'blocked'
                ? 'Notifications are blocked. Allow them in Settings → Notifications.'
                : 'Get notified when an agent finishes or needs you'}
        </span>
        {state.name === 'on' ? (
          <GlassButton size='sm' disabled={busy} onClick={() => void turnOff()}>
            Turn off
          </GlassButton>
        ) : state.name === 'off' ? (
          <GlassButton
            size='sm'
            material='tinted'
            className='bg-primary text-primary-foreground'
            disabled={busy}
            onClick={() => void turnOn()}
          >
            Turn on
          </GlassButton>
        ) : null}
      </div>
      {error ? (
        <p role='alert' className='text-xs text-pretty text-destructive'>
          {error}
        </p>
      ) : null}
    </GlassCard>
  )
}
