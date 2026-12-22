import { useState } from 'react'
import { Loader2Icon, Share2Icon } from 'lucide-react'
import { usePhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'
import { Button } from '../ui/button'
import { NativeShareButton } from './NativeShareButton'

/** Download a selected attachment locally before sharing the actual file. If
 * loading outlasts the browser's gesture, the prepared share button remains. */
export function NativeAttachmentShareButton(props: { url: string; name: string }) {
  const phone = usePhoneLayout()
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  if (
    !phone ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  )
    return null
  if (file) return <NativeShareButton label='Share attachment' data={{ files: [file] }} />
  const prepare = async () => {
    setLoading(true)
    setError(false)
    try {
      const response = await fetch(props.url)
      if (!response.ok) throw new Error('Attachment unavailable')
      const blob = await response.blob()
      const loaded = new File([blob], props.name, { type: blob.type })
      if (!navigator.canShare({ files: [loaded] }))
        throw new Error('File sharing unavailable')
      setFile(loaded)
      if (navigator.userActivation?.isActive !== false) {
        await navigator.share({ files: [loaded] }).catch(() => undefined)
      }
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }
  return (
    <span className='inline-flex items-center gap-1'>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label='Share attachment'
        title='Share attachment'
        disabled={loading}
        onClick={() => void prepare()}
      >
        {loading ? <Loader2Icon className='motion-safe:animate-spin' /> : <Share2Icon />}
      </Button>
      {error ? (
        <span role='status' className='text-xs text-destructive'>
          Sharing unavailable.
        </span>
      ) : null}
    </span>
  )
}
