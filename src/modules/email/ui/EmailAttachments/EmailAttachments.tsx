import { useEffect, useState } from 'react'
import { PaperclipIcon } from 'lucide-react'

import { attachmentPreviewKind } from '../../../../components/FilePreview/utils/attachmentPreviewKind/attachmentPreviewKind'
import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from '../../../../lib/utils'
import type { EmailMessage } from '../../../../schemas/email.schema'
import { formatAttachmentSize, loadEmailAttachment } from '../utils/emailApi/emailApi'

type Attachment = EmailMessage['attachments'][number]

/** Larger images are not fetched just for a thumbnail; they show as a chip. */
const MAX_THUMBNAIL_BYTES = 10 * 1024 * 1024
const MAX_CACHED_THUMBNAILS = 60
// Object URLs of loaded thumbnails, so reopening a thread does not refetch them.
const thumbnails = new Map<string, string>()

const remember = (key: string, url: string): void => {
  thumbnails.set(key, url)
  if (thumbnails.size <= MAX_CACHED_THUMBNAILS) return
  const [oldest] = thumbnails
  if (!oldest) return
  thumbnails.delete(oldest[0])
  URL.revokeObjectURL(oldest[1])
}

function useThumbnail(props: {
  accountId: string
  threadId: string
  messageId: string
  index: number
  file: Attachment
}): { url: string | null; failed: boolean } {
  const key = `${props.accountId}/${props.threadId}/${props.messageId}/${props.index}`
  const [url, setUrl] = useState<string | null>(() => thumbnails.get(key) ?? null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const cached = thumbnails.get(key)
    setFailed(false)
    if (cached) {
      setUrl(cached)
      return
    }
    setUrl(null)
    const controller = new AbortController()
    loadEmailAttachment({
      accountId: props.accountId,
      threadId: props.threadId,
      messageId: props.messageId,
      index: props.index,
      filename: props.file.filename,
      mimeType: props.file.mimeType,
      signal: controller.signal,
    }).then(
      ({ file }) => {
        const loaded = URL.createObjectURL(file)
        remember(key, loaded)
        setUrl(loaded)
      },
      () => {
        if (!controller.signal.aborted) setFailed(true)
      },
    )
    return () => controller.abort()
    // The key covers every input that changes which file loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { url, failed }
}

function AttachmentChip(props: {
  file: Attachment
  outgoing: boolean
  touch: boolean
  onOpen: () => void
}) {
  return (
    <button
      type='button'
      aria-label={`Preview ${props.file.filename}`}
      onClick={props.onOpen}
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        props.touch && 'min-h-9 touch-manipulation px-3',
        props.outgoing
          ? 'bg-info-foreground/15 text-info-foreground hover:bg-info-foreground/25'
          : 'bg-background/70 text-foreground hover:bg-background',
      )}
    >
      <PaperclipIcon className='size-3 shrink-0' />
      <span className='max-w-44 truncate'>{props.file.filename}</span>
      {props.file.size > 0 && (
        <span className='opacity-75'>
          ({formatAttachmentSize({ bytes: props.file.size }).label})
        </span>
      )}
    </button>
  )
}

function AttachmentThumbnail(props: {
  accountId: string
  threadId: string
  messageId: string
  index: number
  file: Attachment
  outgoing: boolean
  touch: boolean
  onOpen: () => void
}) {
  const { url, failed } = useThumbnail(props)
  const [broken, setBroken] = useState(false)
  if (failed || broken)
    return (
      <AttachmentChip
        file={props.file}
        outgoing={props.outgoing}
        touch={props.touch}
        onOpen={props.onOpen}
      />
    )
  return (
    <button
      type='button'
      aria-label={`Preview ${props.file.filename}`}
      title={props.file.filename}
      onClick={props.onOpen}
      className={cn(
        'flex w-40 shrink-0 flex-col overflow-hidden rounded-lg border border-border/60 bg-background/70 text-left text-xs transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        props.touch && 'touch-manipulation',
      )}
    >
      {url ? (
        <img
          src={url}
          alt={props.file.filename}
          className='h-28 w-full object-cover'
          onError={() => setBroken(true)}
        />
      ) : (
        <Skeleton className='h-28 w-full rounded-none' />
      )}
      <span className='flex min-w-0 items-center gap-1 px-2 py-1.5 text-foreground'>
        <span className='truncate'>{props.file.filename}</span>
        {props.file.size > 0 ? (
          <span className='shrink-0 text-muted-foreground'>
            {formatAttachmentSize({ bytes: props.file.size }).label}
          </span>
        ) : null}
      </span>
    </button>
  )
}

/**
 * A message's attachments: images as thumbnails, other files as chips. Either
 * opens the attachment preview.
 */
export function EmailAttachments(props: {
  accountId: string
  threadId: string
  messageId: string
  attachments: Attachment[]
  outgoing: boolean
  /** Phone-sized tap targets. */
  touch?: boolean
  onOpen: (index: number) => void
}) {
  const touch = props.touch ?? false
  const showsThumbnail = (file: Attachment): boolean =>
    attachmentPreviewKind(file).kind === 'image' && file.size <= MAX_THUMBNAIL_BYTES
  const images = props.attachments.flatMap((file, index) =>
    showsThumbnail(file) ? [{ file, index }] : [],
  )
  const others = props.attachments.flatMap((file, index) =>
    showsThumbnail(file) ? [] : [{ file, index }],
  )
  return (
    <div className='flex flex-col gap-1.5 pt-0.5'>
      {images.length > 0 ? (
        <div className='flex flex-wrap gap-1.5'>
          {images.map(({ file, index }) => (
            <AttachmentThumbnail
              key={`${file.filename}-${index}`}
              accountId={props.accountId}
              threadId={props.threadId}
              messageId={props.messageId}
              index={index}
              file={file}
              outgoing={props.outgoing}
              touch={touch}
              onOpen={() => props.onOpen(index)}
            />
          ))}
        </div>
      ) : null}
      {others.length > 0 ? (
        <div className='flex flex-wrap gap-1.5'>
          {others.map(({ file, index }) => (
            <AttachmentChip
              key={`${file.filename}-${index}`}
              file={file}
              outgoing={props.outgoing}
              touch={touch}
              onOpen={() => props.onOpen(index)}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
