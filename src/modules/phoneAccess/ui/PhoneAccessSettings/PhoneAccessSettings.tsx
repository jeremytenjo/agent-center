import { useEffect, useState } from 'react'
import { ExternalLinkIcon, RefreshCwIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { Section } from '../../../../components/ui/Ui'
import {
  phoneAccessStatusSchema,
  phonePairingSchema,
  type PhoneAccessStatus,
  type PhonePairing,
} from '../../core/phoneAccessSettings/phoneAccessSettings'
import { openPhoneAppOnMac } from '../openPhoneAppOnMac/openPhoneAppOnMac'
import { PairingCode } from './PairingCode/PairingCode'
import { desktopBridge } from '../../../../utils/host/host/host'

const messageOf = (reason: unknown): string =>
  reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(reason)

const dateLabel = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Phone access status from the desktop host, and the actions that change it. */
function usePhoneAccess() {
  const bridge = desktopBridge()
  const [status, setStatus] = useState<PhoneAccessStatus | null>(null)
  const [pairing, setPairing] = useState<PhonePairing | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = async (): Promise<PhoneAccessStatus | null> => {
    try {
      const next = phoneAccessStatusSchema.parse(await bridge?.phoneAccessStatus?.())
      setStatus(next)
      return next
    } catch (reason) {
      setError(messageOf(reason))
      return null
    }
  }

  useEffect(() => {
    void refresh()
  }, [bridge])

  // While the QR code is up, watch for the phone that scans it, and drop the code when it expires.
  useEffect(() => {
    if (!pairing) return
    const known = status?.devices.length ?? 0
    const timer = setInterval(() => {
      if (Date.now() > Date.parse(pairing.expiresAt)) return setPairing(null)
      void refresh().then((next) => {
        if (next && next.devices.length > known) setPairing(null)
      })
    }, 2000)
    return () => clearInterval(timer)
  }, [pairing])

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      await action()
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setSaving(false)
    }
  }

  const save = (enabled: boolean) =>
    run(async () => {
      setPairing(null)
      setStatus(
        phoneAccessStatusSchema.parse(
          await bridge?.savePhoneAccessSettings?.({ enabled }),
        ),
      )
    })

  const pair = () =>
    run(async () => setPairing(phonePairingSchema.parse(await bridge?.pairPhone?.())))

  const openOnMac = () =>
    run(async () => {
      const { pairing: active } = await openPhoneAppOnMac({ pairing })
      if (active !== pairing) setPairing(active)
    })

  const revoke = (id: string) =>
    run(async () =>
      setStatus(phoneAccessStatusSchema.parse(await bridge?.revokePhone?.(id))),
    )

  return {
    bridge,
    status,
    pairing,
    setPairing,
    saving,
    error,
    refresh,
    run,
    save,
    pair,
    openOnMac,
    revoke,
  }
}

/**
 * Turns phone access on or off, shows the Tailscale address, pairs a phone
 * with a QR code, and lists the paired phones so one can be removed.
 */
export function PhoneAccessSettings() {
  const {
    bridge,
    status,
    pairing,
    setPairing,
    saving,
    error,
    refresh,
    run,
    save,
    pair,
    openOnMac,
    revoke,
  } = usePhoneAccess()

  if (!bridge?.phoneAccessStatus) return null
  if (!status && !error) return <PhoneAccessSkeleton />

  const enabled = Boolean(status?.settings.enabled)
  const tailscale = status?.tailscale
  const ready = enabled && Boolean(status?.listening) && tailscale?.state === 'running'
  const needsRetry = (enabled && !ready) || Boolean(status?.error || error)
  const retry = () => (enabled ? save(true) : run(refresh))
  return (
    <>
      <Section
        title='Phone access'
        action={
          status ? (
            <Switch
              aria-label='Phone access'
              checked={enabled}
              disabled={saving}
              onCheckedChange={(checked) => void save(checked)}
            />
          ) : null
        }
      >
        <div className='flex flex-col gap-4 text-sm'>
          <p className='max-w-xl text-pretty text-muted-foreground'>
            Read and reply to your agent conversations from your phone. Agent Center
            serves a phone app over Tailscale, so only devices on your tailnet can reach
            it, and each phone must be paired here first. While it is on, ⌘Q keeps Agent
            Center running in the menu bar.
          </p>
          {enabled && tailscale ? (
            <div className='flex flex-col gap-1'>
              <span className='text-muted-foreground'>Address</span>
              {tailscale.state === 'running' && tailscale.url ? (
                <code className='font-mono text-xs break-all'>{tailscale.url}</code>
              ) : (
                <span className='text-pretty text-warning'>{tailscale.message}</span>
              )}
            </div>
          ) : null}
          {status?.error ? (
            <p role='alert' className='text-pretty text-destructive'>
              {status.error}
            </p>
          ) : null}
          {error ? (
            <p role='alert' className='text-pretty text-destructive'>
              {error}
            </p>
          ) : null}
          {needsRetry ? (
            <div>
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={saving}
                onClick={() => void retry()}
              >
                <RefreshCwIcon data-icon='inline-start' />
                {saving ? 'Retrying…' : 'Try again'}
              </Button>
            </div>
          ) : null}
          {ready ? (
            pairing ? (
              <PairingCode
                pairing={pairing}
                saving={saving}
                onOpenOnMac={() => void openOnMac()}
                onCancel={() => setPairing(null)}
              />
            ) : (
              <div className='flex flex-wrap items-center gap-2 border-t pt-4'>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={saving}
                  onClick={() => void pair()}
                >
                  Pair a phone
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={saving}
                  onClick={() => void openOnMac()}
                >
                  <ExternalLinkIcon data-icon='inline-start' />
                  Open on this Mac
                </Button>
              </div>
            )
          ) : null}
        </div>
      </Section>
      {status && status.devices.length > 0 ? (
        <PairedPhones
          status={status}
          saving={saving}
          onRevoke={(id) => void revoke(id)}
        />
      ) : null}
    </>
  )
}

function PhoneAccessSkeleton() {
  return (
    <Section title='Phone access' action={<Skeleton className='h-5 w-9 rounded-full' />}>
      <div className='flex flex-col gap-4'>
        <div className='flex max-w-xl flex-col gap-2'>
          <Skeleton className='h-3.5 w-full' />
          <Skeleton className='h-3.5 w-11/12' />
          <Skeleton className='h-3.5 w-2/3' />
        </div>
        <div className='flex flex-wrap items-center gap-2 border-t pt-4'>
          <Skeleton className='h-8 w-32 rounded-md' />
          <Skeleton className='h-8 w-32 rounded-md' />
        </div>
      </div>
    </Section>
  )
}

function PairedPhones(props: {
  status: PhoneAccessStatus
  saving: boolean
  onRevoke: (id: string) => void
}) {
  const { status, saving } = props
  return (
    <Section title='Paired phones'>
      <ul className='flex flex-col divide-y text-sm'>
        {status.devices.map((device) => (
          <li
            key={device.id}
            className='flex items-center gap-4 py-2 first:pt-0 last:pb-0'
          >
            <div className='flex min-w-0 flex-1 flex-col'>
              <span className='truncate font-medium'>{device.name}</span>
              <span className='text-xs text-muted-foreground'>
                Paired {dateLabel(device.createdAt)}
                {device.lastSeenAt ? ` · last used ${dateLabel(device.lastSeenAt)}` : ''}
                {device.push ? ' · notifications on' : ''}
              </span>
            </div>
            <Button
              variant='destructive'
              size='sm'
              disabled={saving}
              onClick={() => props.onRevoke(device.id)}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  )
}
