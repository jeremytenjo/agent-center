import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react'
import { renderSVG } from 'uqr'

import { Button } from '../../../../../components/ui/button'
import type { PhonePairing } from '../../../core/phoneAccessSettings/phoneAccessSettings'

/** The one-time pairing QR code, with its link to copy or open on this Mac. */
export function PairingCode(props: {
  pairing: PhonePairing
  saving: boolean
  onOpenOnMac: () => void
  onCancel: () => void
}) {
  const { pairing, saving } = props
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    },
    [],
  )

  useEffect(() => {
    setCopied(false)
  }, [pairing])

  const qr = useMemo(
    () =>
      `data:image/svg+xml;utf8,${encodeURIComponent(
        renderSVG(pairing.url, {
          border: 2,
          whiteColor: '#ffffff',
          blackColor: '#000000',
        }),
      )}`,
    [pairing],
  )

  const copyPairingLink = () => {
    void navigator.clipboard?.writeText(pairing.url).then(() => {
      setCopied(true)
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => {
        setCopied(false)
        copyTimer.current = null
      }, 2000)
    })
  }

  return (
    <div className='flex flex-wrap items-start gap-4 border-t pt-4'>
      <img
        src={qr}
        alt='QR code that pairs a phone'
        className='size-44 rounded-lg bg-white'
      />
      <div className='flex max-w-sm flex-col gap-2'>
        <span className='font-medium'>Scan with your phone’s camera</span>
        <span className='text-pretty text-muted-foreground'>
          The phone needs Tailscale, signed in to the same tailnet. Then add the page to
          your Home Screen to use it as an app. The code works once and expires at{' '}
          {new Date(pairing.expiresAt).toLocaleTimeString()}.
        </span>
        <div className='flex flex-wrap items-center gap-2'>
          <Button type='button' variant='outline' size='sm' onClick={copyPairingLink}>
            {copied ? (
              <CheckIcon data-icon='inline-start' />
            ) : (
              <CopyIcon data-icon='inline-start' />
            )}
            {copied ? 'Copied' : 'Copy pairing link'}
          </Button>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={saving}
            onClick={props.onOpenOnMac}
          >
            <ExternalLinkIcon data-icon='inline-start' />
            Open on this Mac
          </Button>
          <Button type='button' variant='ghost' size='sm' onClick={props.onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  )
}
