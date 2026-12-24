import { useEffect, useState } from 'react'
import { DownloadIcon, FileTextIcon, PlayIcon } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../components/ui/dialog'
import { Button } from '../../../../components/ui/button'
import { ZoomableImage } from '../../../../components/ui/ZoomableImage/ZoomableImage'

/** Text files show up to this many characters in the preview. */
const TEXT_PREVIEW_LIMIT = 200_000

const kindOf = (file: File): 'image' | 'video' | 'text' | 'other' => {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  if (
    file.type.startsWith('text/') ||
    /json|xml|yaml|javascript|typescript/.test(file.type) ||
    /\.(md|txt|log|csv|json|ya?ml|tsx?|jsx?|css|html?)$/i.test(file.name)
  )
    return 'text'
  return 'other'
}

const formatSize = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

/** An object URL for the file, revoked when the file changes or the view unmounts. */
function useObjectUrl(file: File): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url
}

function Thumbnail(props: { file: File }) {
  const url = useObjectUrl(props.file)
  const kind = kindOf(props.file)
  if (url && kind === 'image')
    return <img src={url} alt='' className='size-full object-cover' />
  if (url && kind === 'video')
    return (
      <>
        <video
          src={url}
          muted
          playsInline
          preload='metadata'
          className='size-full object-cover'
        />
        <span className='absolute inset-0 flex items-center justify-center bg-black/25'>
          <PlayIcon aria-hidden='true' className='size-4 text-white' />
        </span>
      </>
    )
  return (
    <span className='flex size-full items-center justify-center text-muted-foreground'>
      <FileTextIcon aria-hidden='true' className='size-4' />
    </span>
  )
}

function TextPreview(props: { file: File }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void props.file
      .slice(0, TEXT_PREVIEW_LIMIT)
      .text()
      .then((value) => {
        if (!cancelled) setText(value)
      })
      .catch(() => {
        if (!cancelled) setText('')
      })
    return () => {
      cancelled = true
    }
  }, [props.file])
  if (text === null) return <p className='text-xs text-muted-foreground'>Loading…</p>
  return (
    <pre className='max-h-[60vh] overflow-auto rounded-md bg-muted/40 p-3 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]'>
      {text}
      {props.file.size > TEXT_PREVIEW_LIMIT ? '\n…' : ''}
    </pre>
  )
}

function AttachmentView(props: { file: File }) {
  const url = useObjectUrl(props.file)
  const kind = kindOf(props.file)
  return (
    <section className='flex min-w-0 flex-col gap-2'>
      <div className='flex min-w-0 items-center gap-2 text-xs text-muted-foreground'>
        <span className='min-w-0 truncate text-foreground'>{props.file.name}</span>
        <span className='shrink-0'>{formatSize(props.file.size)}</span>
        {url ? (
          <Button asChild size='sm' variant='outline' className='ml-auto shrink-0'>
            <a href={url} download={props.file.name}>
              <DownloadIcon data-icon='inline-start' />
              Download
            </a>
          </Button>
        ) : null}
      </div>
      {url && kind === 'image' ? (
        <ZoomableImage
          src={url}
          alt={props.file.name}
          className='h-[70vh] rounded-md bg-muted/20'
        />
      ) : url && kind === 'video' ? (
        <video src={url} controls className='max-h-[70vh] w-full rounded-md' />
      ) : kind === 'text' ? (
        <TextPreview file={props.file} />
      ) : (
        <p className='text-sm text-muted-foreground'>No preview for this file type.</p>
      )}
    </section>
  )
}

/**
 * The attachments of a queued message: the first one as a thumbnail (the
 * image itself for images) with a count when there are more. Clicking opens
 * every attachment in a dialog.
 */
export function QueuedAttachments(props: { files: File[] }) {
  const [first] = props.files
  if (!first) return null
  const label =
    props.files.length === 1
      ? `Open attachment ${first.name}`
      : `Open ${props.files.length} attachments`
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type='button'
          aria-label={label}
          title={label}
          className='relative size-10 shrink-0 cursor-zoom-in overflow-hidden rounded-md border border-border/70 bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring'
        >
          <Thumbnail file={first} />
          {props.files.length > 1 ? (
            <span className='absolute right-0.5 bottom-0.5 rounded bg-background/85 px-1 text-[10px] leading-4 text-foreground tabular-nums'>
              {props.files.length}
            </span>
          ) : null}
        </button>
      </DialogTrigger>
      <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-4xl'>
        <DialogHeader>
          <DialogTitle>
            {props.files.length === 1
              ? 'Attachment'
              : `${props.files.length} attachments`}
          </DialogTitle>
          <DialogDescription className='sr-only'>
            Attachments of the message
          </DialogDescription>
        </DialogHeader>
        <div className='flex min-w-0 flex-col gap-6'>
          {props.files.map((file, index) => (
            <AttachmentView key={`${file.name}-${index}`} file={file} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
