import { useState } from 'react'
import { Share2Icon } from 'lucide-react'
import { usePhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import { Button } from '../ui/button'

/** The native share sheet is opened directly from the user's tap. */
export function NativeShareButton(props: {
  data: ShareData
  label: string
  showLabel?: boolean
  /**
   * `outline` matches the outline icon buttons in a header; `message-action`
   * matches a message's muted copy and delete actions.
   */
  appearance?: 'ghost' | 'outline' | 'message-action'
}) {
  const phone = usePhoneLayout()
  const [error, setError] = useState(false)
  if (!phone || typeof navigator.share !== 'function') return null
  if (navigator.canShare && !navigator.canShare(props.data)) return null
  const share = () => {
    setError(false)
    void navigator.share(props.data).catch((reason) => {
      if (reason?.name !== 'AbortError') setError(true)
    })
  }
  if (props.appearance === 'message-action')
    return (
      <button
        type='button'
        aria-label={props.label}
        title={error ? 'Sharing failed.' : props.label}
        className={cn(
          'rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground',
          error && 'text-destructive',
        )}
        onClick={share}
      >
        <Share2Icon className='size-3' />
      </button>
    )
  return (
    <span className='inline-flex shrink-0 items-center gap-1'>
      <Button
        type='button'
        variant={props.appearance === 'outline' ? 'outline' : 'ghost'}
        size={props.showLabel ? 'sm' : 'icon-sm'}
        className={props.appearance === 'outline' ? 'shrink-0' : undefined}
        aria-label={props.label}
        title={props.label}
        onClick={share}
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
