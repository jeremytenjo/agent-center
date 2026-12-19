import { useCallback, useEffect, useState } from 'react'
import { Loader2Icon, Smartphone } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'
import { pairPhone } from '../gatewayApi/gatewayApi'

const deviceName = (): string => {
  const agent = navigator.userAgent
  if (/iPad/.test(agent)) return 'iPad'
  if (/iPhone/.test(agent)) return 'iPhone'
  if (/Android/.test(agent)) return 'Android phone'
  if (/Macintosh/.test(agent)) return 'Mac'
  return 'Phone'
}

/** Deduplicates automatic pairing per code so StrictMode does not redeem a code twice. */
const inFlightPairings = new Map<string, Promise<unknown>>()

/**
 * Automatically pairs this phone with the code from the QR in Agent Center
 * settings and redirects straight into the app once paired.
 */
export function PhonePairing(props: { code: string; onPaired: () => void }) {
  const { code, onPaired } = props
  const [error, setError] = useState<string | null>(null)

  const pair = useCallback(async (): Promise<void> => {
    setError(null)
    let pending = inFlightPairings.get(code)
    if (!pending) {
      pending = pairPhone({ code, name: deviceName() }).finally(() => {
        inFlightPairings.delete(code)
      })
      inFlightPairings.set(code, pending)
    }
    try {
      await pending
      window.location.hash = '#/'
      onPaired()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [code, onPaired])

  useEffect(() => {
    void pair()
  }, [pair])

  if (!error)
    return (
      <Empty className='min-h-dvh'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            <Loader2Icon className='motion-safe:animate-spin' />
          </EmptyMedia>
          <EmptyTitle>Connecting…</EmptyTitle>
          <EmptyDescription className='text-pretty'>
            Pairing this device with Agent Center on your Mac.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  return (
    <Empty className='min-h-dvh'>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          <Smartphone />
        </EmptyMedia>
        <EmptyTitle>Could not pair this phone</EmptyTitle>
        <EmptyDescription role='alert' className='text-pretty text-destructive'>
          {error}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <GlassButton
          size='lg'
          material='tinted'
          className='bg-primary text-primary-foreground'
          onClick={() => void pair()}
        >
          Try again
        </GlassButton>
      </EmptyContent>
    </Empty>
  )
}
