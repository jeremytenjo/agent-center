import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { Card } from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'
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
export function PhonePushNotifications() {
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

  if (state.name === 'loading') {
    return (
      <Card aria-label='Notifications' className='gap-2.5 rounded-2xl p-4'>
        <div className='flex items-start gap-3'>
          <Skeleton className='size-9 shrink-0 rounded-xl' />
          <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
            <Skeleton className='h-4 w-36' />
            <Skeleton className='h-3 w-5/6' />
          </div>
        </div>
        <div className='flex justify-end'>
          <Skeleton className='h-10 w-24 rounded-full' />
        </div>
      </Card>
    )
  }

  const title =
    state.name === 'on'
      ? 'Notifications are on'
      : state.name === 'install'
        ? 'Add to Home Screen for alerts'
        : state.name === 'blocked'
          ? 'Notifications are blocked'
          : state.name === 'unsupported'
            ? 'Notifications unavailable'
            : 'Push notifications'

  const description =
    state.name === 'on'
      ? 'Alerts arrive when an agent finishes, errors, or needs input.'
      : state.name === 'install'
        ? 'Use Share → Add to Home Screen on iOS to receive push notifications.'
        : state.name === 'blocked'
          ? 'Allow notifications for Agent Center in your device Settings.'
          : state.name === 'unsupported'
            ? 'This browser does not support Web Push notifications.'
            : 'Get notified when an agent finishes or needs your input.'

  return (
    <Card aria-label='Notifications' className='gap-2.5 rounded-2xl p-4'>
      <div className='flex items-start gap-3'>
        <span
          aria-hidden='true'
          className={
            state.name === 'on'
              ? 'flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary'
              : 'flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground'
          }
        >
          {state.name === 'on' ? (
            <Bell className='size-4' />
          ) : (
            <BellOff className='size-4' />
          )}
        </span>
        <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <h2 className='text-sm font-semibold'>{title}</h2>
          <p className='text-xs text-pretty text-muted-foreground'>{description}</p>
        </div>
      </div>
      {state.name === 'on' || state.name === 'off' ? (
        <div className='flex items-center justify-end'>
          {state.name === 'on' ? (
            <Button
              variant='outline'
              size='lg'
              className='touch-manipulation'
              disabled={busy}
              onClick={() => void turnOff()}
            >
              {busy ? 'Turning off…' : 'Turn off'}
            </Button>
          ) : (
            <Button
              size='lg'
              className='touch-manipulation'
              disabled={busy}
              onClick={() => void turnOn()}
            >
              {busy ? 'Turning on…' : 'Turn on'}
            </Button>
          )}
        </div>
      ) : null}
      {error ? (
        <p
          role='alert'
          className='rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
        >
          {error}
        </p>
      ) : null}
    </Card>
  )
}
