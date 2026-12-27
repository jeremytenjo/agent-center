import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { ArrowDownToLineIcon, Loader2Icon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Card } from '../../../../components/ui/card'
import {
  applyHostUpdate,
  readHostUpdateStatus,
  readPhoneSession,
} from '../gatewayApi/gatewayApi'

/**
 * Lets a paired phone switch Agent Center on the Mac to an already-promoted
 * snapshot (the same Update action the desktop title bar shows).
 */
export function PhoneHostUpdate() {
  const status = useSWR('/gateway/host-update', readHostUpdateStatus, {
    refreshInterval: 15_000,
    revalidateOnFocus: true,
  })
  const [busy, setBusy] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!restarting) return
    let active = true
    let sawOffline = false
    const timer = window.setInterval(() => {
      void readPhoneSession()
        .then(() => {
          if (!active) return
          if (sawOffline) window.location.reload()
          else
            void status.mutate().then((next) => {
              if (!active || !next) return
              if (next.phase === 'waiting' || next.phase === 'failed')
                setRestarting(false)
              else if (!next.available && next.phase === 'idle') window.location.reload()
            })
        })
        .catch(() => {
          sawOffline = true
        })
    }, 2_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [restarting, status])

  const data = status.data
  const visible =
    restarting ||
    Boolean(
      data &&
      (data.available ||
        data.preparing ||
        data.phase === 'waiting' ||
        data.phase === 'failed'),
    )
  if (!visible) return null

  const runUpdate = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await applyHostUpdate()
      const next = await status.mutate().catch(() => undefined)
      if (next?.phase !== 'waiting' && next?.phase !== 'failed') setRestarting(true)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason)
      // If the Mac host closes the gateway mid-request to restart, enter the
      // restarting overlay instead of flashing a transient 502/network error.
      if (reason instanceof TypeError || /^50[234]\b/.test(message.trim())) {
        setRestarting(true)
      } else {
        setError(message)
      }
    } finally {
      setBusy(false)
    }
  }

  const waiting = data?.phase === 'waiting'
  const preparing = !restarting && Boolean(data?.preparing || data?.phase === 'preparing')
  const failed = data?.phase === 'failed'
  const title = restarting
    ? 'Updating Agent Center…'
    : waiting
      ? 'Update waiting for agents'
      : preparing
        ? 'Preparing update…'
        : failed
          ? 'Update failed'
          : 'Update available'

  const description = restarting
    ? 'Restarting Agent Center on your Mac. This page will reload once it is back.'
    : waiting
      ? `${data?.reason ?? 'An agent is still running.'} Agent Center will restart once it finishes.`
      : preparing
        ? 'A new Agent Center snapshot is building on your Mac.'
        : failed
          ? (data?.message ?? 'Could not apply the update on your Mac.')
          : data?.currentCommit
            ? `Agent Center ${data.currentCommit} is ready to install on your Mac.`
            : 'A new Agent Center build is ready to install on your Mac.'

  const canTrigger = Boolean(data?.available) && !restarting && !waiting && !preparing

  const card = (
    <Card
      aria-label='Agent Center update'
      className={
        restarting
          ? 'w-full max-w-sm gap-2.5 rounded-2xl p-5 shadow-lg'
          : 'gap-2.5 rounded-2xl p-4'
      }
    >
      <div className='flex items-start gap-3'>
        <span
          aria-hidden='true'
          className='flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary'
        >
          {restarting || preparing || waiting ? (
            <Loader2Icon className='size-4 motion-safe:animate-spin' />
          ) : (
            <ArrowDownToLineIcon className='size-4' />
          )}
        </span>
        <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <h2 className='text-sm font-semibold'>{title}</h2>
          <p className='text-xs text-pretty text-muted-foreground'>{description}</p>
        </div>
      </div>
      {error ? <ErrorMessage size='sm' message={error} /> : null}
      {canTrigger ? (
        <div className='flex items-center justify-end'>
          <Button
            size='lg'
            className='touch-manipulation'
            disabled={busy}
            onClick={() => void runUpdate()}
          >
            {busy ? 'Updating…' : 'Update'}
          </Button>
        </div>
      ) : null}
    </Card>
  )

  if (restarting) {
    return (
      <div
        role='status'
        aria-live='polite'
        className='fixed inset-0 z-50 flex items-center justify-center bg-background/95 p-6 backdrop-blur-sm'
      >
        {card}
      </div>
    )
  }

  return card
}
