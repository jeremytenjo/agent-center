import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import {
  TransformComponent,
  TransformWrapper,
  useControls,
  useTransformComponent,
} from 'react-zoom-pan-pinch'

import { cn } from '../../lib/utils'
import { Button } from '../ui/button'

export const MAX_ZOOM_SCALE = 8

/**
 * Zoom out, the current scale, zoom in and reset. Render it inside a
 * `TransformWrapper`; it floats at the bottom of the nearest positioned parent.
 */
export function ZoomControls(props: { className?: string }) {
  const scale = useTransformComponent(({ state }) => state.scale)
  const { zoomIn, zoomOut, resetTransform } = useControls()
  const zoomed = scale > 1.001
  return (
    <div
      role='group'
      aria-label='Image zoom'
      className={cn(
        'absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-border/70 bg-background/85 p-1 shadow-lg backdrop-blur',
        props.className,
      )}
    >
      <Button
        type='button'
        size='icon-sm'
        variant='ghost'
        aria-label='Zoom out'
        title='Zoom out'
        disabled={!zoomed}
        className='touch-manipulation'
        onClick={() => zoomOut()}
      >
        <ZoomOutIcon />
      </Button>
      <span className='min-w-10 text-center text-xs tabular-nums text-muted-foreground'>
        {Math.round(scale * 100)}%
      </span>
      <Button
        type='button'
        size='icon-sm'
        variant='ghost'
        aria-label='Zoom in'
        title='Zoom in'
        disabled={scale >= MAX_ZOOM_SCALE}
        className='touch-manipulation'
        onClick={() => zoomIn()}
      >
        <ZoomInIcon />
      </Button>
      <Button
        type='button'
        size='icon-sm'
        variant='ghost'
        aria-label='Reset zoom'
        title='Reset zoom'
        disabled={!zoomed}
        className='touch-manipulation'
        onClick={() => resetTransform()}
      >
        <RotateCcwIcon />
      </Button>
    </div>
  )
}

function ZoomableImageContent(props: {
  src: string
  alt: string
  contentClassName?: string
  imageClassName?: string
  onError?: () => void
}) {
  const zoomed = useTransformComponent(({ state }) => state.scale > 1.001)
  return (
    <>
      <TransformComponent
        wrapperClass={cn(
          '!h-full !w-full',
          zoomed && 'cursor-grab active:cursor-grabbing',
        )}
        contentClass={cn(
          '!h-full !w-full flex items-center justify-center',
          props.contentClassName,
        )}
      >
        <img
          src={props.src}
          alt={props.alt}
          draggable={false}
          onError={props.onError}
          className={cn(
            'max-h-full max-w-full select-none object-contain',
            props.imageClassName,
          )}
        />
      </TransformComponent>
      <ZoomControls />
    </>
  )
}

export function ZoomableImage(props: {
  src: string
  alt: string
  className?: string
  contentClassName?: string
  imageClassName?: string
  onError?: () => void
}) {
  return (
    <div
      className={cn('relative h-full w-full overflow-hidden touch-none', props.className)}
    >
      <TransformWrapper
        key={props.src}
        initialScale={1}
        minScale={1}
        maxScale={MAX_ZOOM_SCALE}
        centerOnInit
        doubleClick={{ mode: 'toggle', step: 2 }}
        wheel={{ step: 0.15 }}
      >
        <ZoomableImageContent
          src={props.src}
          alt={props.alt}
          contentClassName={props.contentClassName}
          imageClassName={props.imageClassName}
          onError={props.onError}
        />
      </TransformWrapper>
    </div>
  )
}
