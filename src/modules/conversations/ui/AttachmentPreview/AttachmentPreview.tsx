import { useEffect, useState } from 'react'
import { FileTextIcon, ImageIcon, PlayIcon, XIcon } from 'lucide-react'

import { ImageAnnotator } from './ImageAnnotator/ImageAnnotator'
import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../components/ui/dialog'
import { cn } from 'cn'

type AttachmentPreviewProps = {
  file: File
  onRemove: () => void
  onReplace?: (file: File) => void
  className?: string
}

export function AttachmentPreview(props: AttachmentPreviewProps) {
  const isImage = props.file.type.startsWith('image/')
  const isVideo = props.file.type.startsWith('video/')
  const isMedia = isImage || isVideo
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  useEffect(() => {
    if (!isMedia) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(props.file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [isMedia, props.file])

  const thumbnail = isMedia ? (
    previewUrl ? (
      isVideo ? (
        <>
          <video
            src={previewUrl}
            muted
            playsInline
            preload='metadata'
            className='size-full object-cover'
          />
          <span className='absolute inset-0 flex items-center justify-center bg-black/25'>
            <PlayIcon aria-hidden='true' className='size-5 text-white' />
          </span>
        </>
      ) : (
        <img src={previewUrl} alt='' className='size-full object-cover' />
      )
    ) : (
      <span className='flex size-full items-center justify-center text-muted-foreground'>
        <ImageIcon aria-hidden='true' className='size-5' />
      </span>
    )
  ) : null

  if (isMedia) {
    return (
      <div
        className={cn(
          'relative size-16 shrink-0 overflow-hidden rounded-lg border border-border/80 bg-background',
          props.className,
        )}
      >
        {previewUrl ? (
          <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
            <DialogTrigger asChild>
              <button
                type='button'
                className='group relative block size-full cursor-zoom-in overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring'
                aria-label={`Preview ${props.file.name}`}
              >
                {thumbnail}
              </button>
            </DialogTrigger>
            <DialogContent className='sm:max-w-4xl'>
              <DialogHeader>
                <DialogTitle className='sr-only'>{props.file.name}</DialogTitle>
                <DialogDescription className='sr-only'>
                  Attachment preview
                </DialogDescription>
              </DialogHeader>
              {isImage ? (
                <ImageAnnotator
                  src={previewUrl}
                  fileName={props.file.name}
                  onSave={
                    props.onReplace
                      ? (next) => {
                          props.onReplace?.(next)
                          setPreviewOpen(false)
                        }
                      : undefined
                  }
                />
              ) : (
                <video
                  src={previewUrl}
                  controls
                  autoPlay
                  className='max-h-[70vh] w-full rounded-md'
                />
              )}
            </DialogContent>
          </Dialog>
        ) : (
          <span className='flex size-full items-center justify-center text-muted-foreground'>
            <ImageIcon aria-hidden='true' className='size-5' />
          </span>
        )}
        <button
          type='button'
          aria-label={`Remove ${props.file.name}`}
          title={`Remove ${props.file.name}`}
          onClick={props.onRemove}
          className='absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-background/85 text-foreground shadow-sm backdrop-blur transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
        >
          <XIcon aria-hidden='true' className='size-3' />
        </button>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-card/60 py-1 pl-2 pr-1 text-xs text-foreground',
        props.className,
      )}
    >
      <FileTextIcon
        aria-hidden='true'
        className='size-3.5 shrink-0 text-muted-foreground'
      />
      <span className='min-w-0 max-w-52 truncate'>{props.file.name}</span>
      <Button
        type='button'
        size='icon-xs'
        variant='ghost'
        className='size-6 shrink-0'
        aria-label={`Remove ${props.file.name}`}
        onClick={props.onRemove}
      >
        <XIcon className='size-3' />
      </Button>
    </div>
  )
}
