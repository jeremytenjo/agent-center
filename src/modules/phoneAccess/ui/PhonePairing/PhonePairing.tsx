import { useState } from 'react'
import { Smartphone } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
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
  return 'Phone'
}

/**
 * Pairs this phone with the code from the QR in Agent Center settings. The
 * person presses the button, so a link preview that opens the URL does not
 * use up the code.
 */
export function PhonePairing(props: { code: string; onPaired: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pair = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await pairPhone({ code: props.code, name: deviceName() })
      window.location.hash = '#/'
      props.onPaired()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Empty className='min-h-dvh'>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          <Smartphone />
        </EmptyMedia>
        <EmptyTitle>Pair this phone</EmptyTitle>
        <EmptyDescription className='text-pretty'>
          This phone will be able to read and send messages in your Agent Center
          conversations. You can remove it in Agent Center settings at any time.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size='lg' disabled={busy} onClick={() => void pair()}>
          {busy ? 'Pairing…' : 'Pair this phone'}
        </Button>
        {error ? (
          <p role='alert' className='text-sm text-pretty text-destructive'>
            {error}
          </p>
        ) : null}
      </EmptyContent>
    </Empty>
  )
}
