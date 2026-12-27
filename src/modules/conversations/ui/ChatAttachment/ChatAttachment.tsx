import { useState } from 'react'
import { PaperclipIcon, PlayIcon, XIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { ZoomableImage } from '../../../../components/ui/ZoomableImage/ZoomableImage'
import { NativeAttachmentShareButton } from '../../../../components/ui/NativeShareButton/NativeAttachmentShareButton'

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
        <DialogContent
          showCloseButton={false}
          className='h-dvh w-screen max-w-none place-items-center gap-0 overflow-hidden rounded-none bg-background/40 p-4 sm:max-w-none supports-backdrop-filter:backdrop-blur-2xl'
        >
          <DialogTitle className='sr-only'>{props.alt ?? 'Image preview'}</DialogTitle>
          {/* Below the status bar and notch, where a phone can reach them. */}
          <div className='absolute inset-x-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex items-center justify-between gap-2'>
            {open ? (
              <NativeAttachmentShareButton
                key={props.src}
                url={props.src}
                name={props.alt || 'image.png'}
              />
            ) : (
              <span />
            )}
            <DialogClose asChild>
              <Button
                variant='secondary'
                size='icon-lg'
                className='rounded-full shadow-sm'
                aria-label='Close preview'
              >
                <XIcon />
              </Button>
            </DialogClose>
          </div>
          <ZoomableImage src={props.src} alt={props.alt ?? 'Generated image'} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function ChatVideo(props: { src: string; name: string; thumbnail?: boolean }) {
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  if (failed)
    return (
      <span className='inline-flex items-center gap-1'>
        <a
          href={props.src}
          target='_blank'
          rel='noreferrer'
          className='inline-flex w-fit items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-1 text-xs text-muted-foreground hover:text-foreground'
        >
          <PaperclipIcon aria-hidden='true' className='size-3' />
          {props.name}
        </a>
        <NativeAttachmentShareButton key={props.src} url={props.src} name={props.name} />
      </span>
    )
  return (
    <>
      <button
        type='button'
        onClick={() => setOpen(true)}
        aria-label={`Play video ${props.name}`}
        className='relative my-2 block max-w-full cursor-pointer overflow-hidden rounded-lg border border-border bg-muted'
      >
        <video
          src={props.src}
          muted
          playsInline
          preload='metadata'
          onError={() => setFailed(true)}
          className={
            props.thumbnail
              ? 'size-24 object-cover'
              : 'max-h-80 max-w-full object-contain'
          }
        />
        <span className='absolute inset-0 flex items-center justify-center bg-black/25'>
          <span className='flex size-9 items-center justify-center rounded-full bg-black/60 text-white shadow-sm'>
            <PlayIcon
              aria-hidden='true'
              className='size-4 translate-x-0.5 fill-current'
            />
          </span>
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className='h-dvh w-screen max-w-none place-items-center gap-0 overflow-hidden rounded-none bg-background/40 p-4 sm:max-w-none supports-backdrop-filter:backdrop-blur-2xl'
        >
          <DialogTitle className='sr-only'>{props.name}</DialogTitle>
          <div className='absolute inset-x-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex items-center justify-between gap-2'>
            {open ? (
              <NativeAttachmentShareButton
                key={props.src}
                url={props.src}
                name={props.name}
              />
            ) : (
              <span />
            )}
            <DialogClose asChild>
              <Button
                variant='secondary'
                size='icon-lg'
                className='rounded-full shadow-sm'
                aria-label='Close preview'
              >
                <XIcon />
              </Button>
            </DialogClose>
          </div>
          <video
            src={props.src}
            controls
            autoPlay
            playsInline
            className='max-h-[85vh] max-w-full rounded-lg'
          />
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
  if (/\.(mp4|m4v|webm|mov|ogv)$/i.test(props.name))
    return <ChatVideo src={props.src} name={props.name} thumbnail={props.thumbnail} />
  return (
    <span className='inline-flex items-center gap-1'>
      <a
        href={props.src}
        target='_blank'
        rel='noreferrer'
        className='inline-flex w-fit items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-1 text-xs text-muted-foreground hover:text-foreground'
      >
        <PaperclipIcon aria-hidden='true' className='size-3' />
        {props.name}
      </a>
      <NativeAttachmentShareButton key={props.src} url={props.src} name={props.name} />
    </span>
  )
}
