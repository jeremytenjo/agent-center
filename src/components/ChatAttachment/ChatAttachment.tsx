import { useState } from 'react'
import { PaperclipIcon, RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import {
  TransformComponent,
  TransformWrapper,
  useControls,
  useTransformComponent,
} from 'react-zoom-pan-pinch'

import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog'
import { cn } from '../../lib/utils'

function ZoomableImage(props: { src: string; alt: string }) {
  const scale = useTransformComponent(({ state }) => state.scale)
  const { zoomIn, zoomOut, resetTransform } = useControls()
  const zoomed = scale > 1.001
  return (
    <>
      <TransformComponent
        wrapperClass={cn(
          '!h-full !w-full',
          zoomed && 'cursor-grab active:cursor-grabbing',
        )}
        contentClass='!h-full !w-full flex items-center justify-center'
      >
        <img
          src={props.src}
          alt={props.alt}
          draggable={false}
          className='max-h-full max-w-full select-none object-contain'
        />
      </TransformComponent>
      <div
        role='group'
        aria-label='Image zoom'
        className='absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-border/70 bg-background/85 p-1 shadow-lg backdrop-blur'
      >
        <Button
          type='button'
          size='icon-sm'
          variant='ghost'
          aria-label='Zoom out'
          title='Zoom out'
          disabled={!zoomed}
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
          disabled={scale >= 8}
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
          onClick={() => resetTransform()}
        >
          <RotateCcwIcon />
        </Button>
      </div>
    </>
  )
}

export function ChatImage(props: { src: string; alt?: string; thumbnail?: boolean }) {
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  if (failed)
    return (
      <span className='my-2 block text-xs text-muted-foreground'>
        {props.alt ? `${props.alt} unavailable.` : 'Image unavailable.'}
      </span>
    )
  return (
    <>
      <button
        type='button'
        onClick={() => setOpen(true)}
        aria-label='Open image preview'
        className='my-2 block max-w-full cursor-zoom-in rounded-lg'
      >
        <img
          src={props.src}
          alt={props.alt ?? 'Generated image'}
          loading='lazy'
          onError={() => setFailed(true)}
          className={
            props.thumbnail
              ? 'size-24 rounded-lg border border-border bg-muted object-cover'
              : 'max-h-80 max-w-full rounded-lg border border-border bg-muted object-contain'
          }
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className='h-dvh w-screen max-w-none place-items-center gap-0 overflow-hidden rounded-none bg-background/40 p-4 sm:max-w-none supports-backdrop-filter:backdrop-blur-2xl'>
          <DialogTitle className='sr-only'>{props.alt ?? 'Image preview'}</DialogTitle>
          <TransformWrapper
            initialScale={1}
            minScale={1}
            maxScale={8}
            centerOnInit
            doubleClick={{ mode: 'toggle', step: 2 }}
            wheel={{ step: 0.15 }}
          >
            <ZoomableImage src={props.src} alt={props.alt ?? 'Generated image'} />
          </TransformWrapper>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function ChatAttachment(props: {
  src: string
  name: string
  thumbnail?: boolean
}) {
  if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(props.name))
    return <ChatImage src={props.src} alt={props.name} thumbnail={props.thumbnail} />
  return (
    <a
      href={props.src}
      target='_blank'
      rel='noreferrer'
      className='inline-flex w-fit items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-1 text-xs text-muted-foreground hover:text-foreground'
    >
      <PaperclipIcon aria-hidden='true' className='size-3' />
      {props.name}
    </a>
  )
}
