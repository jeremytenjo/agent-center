import { useEffect, useState } from 'react'
import {
  FileQuestionIcon,
  ImageOffIcon,
  RotateCcwIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from 'lucide-react'
import { TransformComponent, TransformWrapper } from 'react-zoom-pan-pinch'

import type { ProjectMedia } from '../../../../utils/project/projectMedia/projectMedia'
import { cn } from 'cn'
import { Button } from '../../../../components/ui/button'

export type BinarySide = 'working' | 'head'
type PreviewMode = 'compare' | 'working' | 'head'

function stateLabel(props: {
  workingAvailable: boolean
  headAvailable: boolean
}): string {
  if (props.workingAvailable && props.headAvailable)
    return 'Modified since the last commit'
  if (props.workingAvailable) return 'Added since the last commit'
  if (props.headAvailable) return 'Deleted since the last commit'
  return 'No readable version'
}

function MediaImage(props: {
  label: string
  name: string
  src: string
  failed: boolean
  onError: () => void
}) {
  return (
    <figure className='flex min-h-0 min-w-0 flex-1 flex-col gap-1'>
      {props.failed ? (
        <>
          <figcaption className='text-[11px] font-medium text-muted-foreground'>
            {props.label}
          </figcaption>
          <div className='flex min-h-0 min-w-0 flex-1 items-center justify-center rounded-lg border border-border bg-muted/20 p-2'>
            <span className='flex items-center gap-1.5 text-xs text-muted-foreground'>
              <ImageOffIcon aria-hidden='true' className='size-4' />
              Preview unavailable
            </span>
          </div>
        </>
      ) : (
        <TransformWrapper key={props.src} initialScale={1} minScale={1} maxScale={8}>
          {({ zoomIn, zoomOut, resetTransform }) => (
            <>
              <figcaption className='flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground'>
                {props.label}
                <span
                  className='flex items-center gap-1'
                  role='group'
                  aria-label={`${props.label} image zoom`}
                >
                  <Button
                    variant='ghost'
                    size='icon-xs'
                    aria-label={`Zoom out ${props.label} image`}
                    onClick={() => zoomOut()}
                  >
                    <ZoomOutIcon />
                  </Button>
                  <Button
                    variant='ghost'
                    size='icon-xs'
                    aria-label={`Reset ${props.label} image zoom`}
                    onClick={() => resetTransform()}
                  >
                    <RotateCcwIcon />
                  </Button>
                  <Button
                    variant='ghost'
                    size='icon-xs'
                    aria-label={`Zoom in ${props.label} image`}
                    onClick={() => zoomIn()}
                  >
                    <ZoomInIcon />
                  </Button>
                </span>
              </figcaption>
              <div className='flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-lg border border-border bg-muted/20 p-2'>
                <TransformComponent
                  wrapperClass='!h-full !w-full'
                  contentClass='!h-full !w-full flex items-center justify-center'
                >
                  <img
                    src={props.src}
                    alt={`${props.name} ${props.label.toLowerCase()}`}
                    onError={props.onError}
                    draggable={false}
                    className='max-h-full max-w-full object-contain'
                  />
                </TransformComponent>
              </div>
            </>
          )}
        </TransformWrapper>
      )}
    </figure>
  )
}

/** Why a binary file has no preview, and how it changed since the last commit. */
function BinaryUnavailable(props: {
  hasMedia: boolean
  workingAvailable: boolean
  headAvailable: boolean
}) {
  return (
    <div className='flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border p-6 text-center'>
      <FileQuestionIcon aria-hidden='true' className='size-5 text-muted-foreground' />
      <p className='text-sm font-medium'>
        {props.hasMedia ? 'Preview unavailable' : 'No preview for this binary file'}
      </p>
      <p className='max-w-sm text-xs text-pretty text-muted-foreground'>
        {props.hasMedia
          ? 'Source control could not load a readable version of this file.'
          : 'Source control previews images, video, audio, and PDF files. This format is not supported.'}
      </p>
      <p className='text-[11px] text-muted-foreground'>
        {stateLabel({
          workingAvailable: props.workingAvailable,
          headAvailable: props.headAvailable,
        })}
      </p>
    </div>
  )
}

function PreviewModeToggle(props: {
  mode: PreviewMode
  onMode: (mode: PreviewMode) => void
}) {
  const { mode } = props
  return (
    <div className='flex justify-end gap-1' role='group' aria-label='Preview version'>
      <Button
        size='sm'
        variant={mode === 'compare' ? 'secondary' : 'ghost'}
        aria-pressed={mode === 'compare'}
        onClick={() => props.onMode('compare')}
      >
        Compare
      </Button>
      <Button
        size='sm'
        variant={mode === 'head' ? 'secondary' : 'ghost'}
        aria-pressed={mode === 'head'}
        onClick={() => props.onMode('head')}
      >
        Before
      </Button>
      <Button
        size='sm'
        variant={mode === 'working' ? 'secondary' : 'ghost'}
        aria-pressed={mode === 'working'}
        onClick={() => props.onMode('working')}
      >
        After
      </Button>
    </div>
  )
}

export function BinaryView(props: {
  path: string
  media: ProjectMedia | null
  workingAvailable: boolean
  headAvailable: boolean
  mediaUrl: (side: BinarySide) => string
}) {
  const [mode, setMode] = useState<PreviewMode>('compare')
  const [failed, setFailed] = useState<{ working: boolean; head: boolean }>({
    working: false,
    head: false,
  })
  const both = props.workingAvailable && props.headAvailable
  useEffect(() => {
    setFailed({ working: false, head: false })
    setMode('compare')
  }, [props.path, props.workingAvailable, props.headAvailable])
  const name = props.path.split('/').pop() ?? props.path
  const effectiveMode: PreviewMode = both
    ? mode
    : props.workingAvailable
      ? 'working'
      : 'head'
  const showWorking =
    props.workingAvailable && (effectiveMode === 'compare' || effectiveMode === 'working')
  const showHead =
    props.headAvailable && (effectiveMode === 'compare' || effectiveMode === 'head')
  const activeSide: BinarySide = props.workingAvailable ? 'working' : 'head'
  const activeLabel =
    activeSide === 'working'
      ? both
        ? 'After'
        : 'After (new file)'
      : both
        ? 'Before'
        : 'Before (deleted)'
  const failSide = (side: BinarySide): void => {
    setFailed((current) => (current[side] ? current : { ...current, [side]: true }))
  }
  if (!props.media || (!props.workingAvailable && !props.headAvailable))
    return (
      <BinaryUnavailable
        hasMedia={Boolean(props.media)}
        workingAvailable={props.workingAvailable}
        headAvailable={props.headAvailable}
      />
    )
  return (
    <div className='flex min-h-0 flex-1 flex-col gap-2'>
      {props.media.kind === 'image' && both ? (
        <PreviewModeToggle mode={mode} onMode={setMode} />
      ) : null}
      {props.media.kind === 'image' ? (
        <div
          className={cn(
            'flex min-h-0 flex-1 gap-2',
            showWorking && showHead ? 'flex-col sm:flex-row' : 'flex-col',
          )}
        >
          {showHead ? (
            <MediaImage
              label={both ? 'Before' : 'Before (deleted)'}
              name={name}
              src={props.mediaUrl('head')}
              failed={failed.head}
              onError={() => failSide('head')}
            />
          ) : null}
          {showWorking ? (
            <MediaImage
              label={both ? 'After' : 'After (new file)'}
              name={name}
              src={props.mediaUrl('working')}
              failed={failed.working}
              onError={() => failSide('working')}
            />
          ) : null}
        </div>
      ) : props.media.kind === 'pdf' ? (
        <iframe
          title={name}
          src={props.mediaUrl(activeSide)}
          className='min-h-0 w-full flex-1 rounded-lg border border-border bg-background'
        />
      ) : (
        <div className='flex min-h-0 flex-1 flex-col items-center justify-center gap-2'>
          <p className='text-[11px] font-medium text-muted-foreground'>{activeLabel}</p>
          {failed[activeSide] ? (
            <span className='flex items-center gap-1.5 text-xs text-muted-foreground'>
              <ImageOffIcon aria-hidden='true' className='size-4' />
              Preview unavailable
            </span>
          ) : props.media.kind === 'video' ? (
            <video
              src={props.mediaUrl(activeSide)}
              controls
              preload='metadata'
              onError={() => failSide(activeSide)}
              className='max-h-full max-w-full rounded-lg'
              aria-label={name}
            />
          ) : (
            <audio
              src={props.mediaUrl(activeSide)}
              controls
              preload='metadata'
              onError={() => failSide(activeSide)}
              className='w-full max-w-xl'
              aria-label={name}
            />
          )}
        </div>
      )}
    </div>
  )
}
