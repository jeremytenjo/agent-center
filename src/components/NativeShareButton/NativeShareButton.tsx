import { useState } from 'react'
import { Share2Icon } from 'lucide-react'
import { usePhoneLayout } from '../../lib/host/usePhoneLayout'
import { Button } from '../ui/button'

/** The native share sheet is opened directly from the user's tap. */
export function NativeShareButton(props: {
  data: ShareData
  label: string
  showLabel?: boolean
}) {
  const phone = usePhoneLayout()
  const [error, setError] = useState(false)
  if (!phone || typeof navigator.share !== 'function') return null
  if (navigator.canShare && !navigator.canShare(props.data)) return null
  return (
    <span className='inline-flex shrink-0 items-center gap-1'>
      <Button
        type='button'
        variant='ghost'
        size={props.showLabel ? 'sm' : 'icon-sm'}
        aria-label={props.label}
        title={props.label}
        onClick={() => {
          setError(false)
          void navigator.share(props.data).catch((reason) => {
            if (reason?.name !== 'AbortError') setError(true)
          })
        }}
      >
        <Share2Icon />
        {props.showLabel ? 'Share' : null}
      </Button>
      {error ? (
        <span role='status' className='text-xs text-destructive'>
          Sharing failed.
        </span>
      ) : null}
    </span>
  )
}
