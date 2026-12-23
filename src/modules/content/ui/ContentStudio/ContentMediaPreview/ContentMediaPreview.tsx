import { Button } from '../../../../../components/ui/button'
import { getProjectMedia } from '../../../../../utils/project/projectMedia/projectMedia'
import { StudioText } from '../StudioControls'
import { desktopBridge } from '../../../../../utils/host/host/host'

/** Reveals a colocated media attachment in Finder / Explorer (desktop app only). */
export function RevealMediaButton(props: {
  path: string
  onError?: (error: unknown) => void
}) {
  const desktop = desktopBridge()
  if (!desktop?.revealProject) return null
  return (
    <Button
      size='xs'
      variant='outline'
      onClick={() =>
        void desktop.revealProject(props.path).catch((error) => props.onError?.(error))
      }
    >
      {desktop.isMac ? 'Open in Finder' : 'Show in Folder'}
    </Button>
  )
}

/** Single media attachment card in the Content Studio inspector. */
export function ContentMediaItem(props: {
  asset: { name: string; size: number; lfsPointer?: boolean }
  path: string
  src: string
  active: boolean
  alt: string
  busy: boolean
  disabled: boolean
  onAltChange: (alt: string) => void
  onInsert: () => void
  onRename: () => void
  onRemove: () => void
  onError: (error: unknown) => void
}) {
  const { asset } = props
  return (
    <div className='flex flex-col gap-2 border-b pb-2'>
      <div className='break-all font-medium'>{asset.name}</div>
      <div className='text-xs text-muted-foreground'>
        {new Intl.NumberFormat(undefined, {
          style: 'unit',
          unit: 'kilobyte',
          maximumFractionDigits: 1,
        }).format(asset.size / 1024)}
        {asset.lfsPointer ? ' · Git LFS pointer' : ''}
      </div>
      {!asset.lfsPointer && props.active && (
        <ContentMediaPreview name={asset.name} src={props.src} />
      )}
      <StudioText
        label={'Alt text for ' + asset.name}
        value={props.alt}
        disabled={props.busy}
        onChange={props.onAltChange}
      />
      <div className='flex flex-wrap gap-1'>
        <Button
          size='xs'
          variant='outline'
          disabled={props.busy}
          onClick={props.onInsert}
        >
          Insert reference
        </Button>
        <RevealMediaButton path={props.path} onError={props.onError} />
        <Button
          size='xs'
          variant='outline'
          disabled={props.disabled}
          onClick={props.onRename}
        >
          Rename
        </Button>
        <Button
          size='xs'
          variant='ghost'
          disabled={props.disabled}
          onClick={props.onRemove}
        >
          Remove
        </Button>
      </div>
    </div>
  )
}

/** Inline media preview for an attached file in the Content Studio inspector. */
export function ContentMediaPreview(props: { name: string; src: string }) {
  const kind = getProjectMedia({ path: props.name }).media?.kind
  if (kind === 'image')
    return (
      <img
        src={props.src}
        alt={props.name}
        loading='lazy'
        className='h-24 w-full object-contain'
      />
    )
  if (kind === 'video')
    return (
      <video
        aria-label={props.name}
        controls
        preload='none'
        src={props.src}
        className='max-h-44'
      />
    )
  if (kind === 'audio')
    return (
      <audio
        aria-label={props.name}
        controls
        preload='none'
        src={props.src}
        className='w-full'
      />
    )
  return null
}
