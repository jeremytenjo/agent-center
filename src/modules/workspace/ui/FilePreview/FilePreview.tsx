import { useEffect, useMemo, useState } from 'react'
import { FileIcon } from 'lucide-react'

import { Skeleton } from '@agent-center/components/ui/skeleton'
import { ZoomableImage } from '@agent-center/components/ui/ZoomableImage/ZoomableImage'
import { DocumentFramePreview } from './DocumentFramePreview/DocumentFramePreview'
import { PdfPreview } from './PdfPreview/PdfPreview'
import {
  attachmentPreviewKind,
  resolveAttachmentMimeType,
} from './utils/attachmentPreviewKind/attachmentPreviewKind'

/** What is known about a file before its bytes load. */
export type PreviewedFile = { filename: string; mimeType: string; size: number }

const MAX_TEXT_PREVIEW = 1024 * 1024

function TextPreview(props: { file: File }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void props.file
      .slice(0, MAX_TEXT_PREVIEW)
      .text()
      .then((value) => {
        if (!cancelled) setText(value)
      })
    return () => {
      cancelled = true
    }
  }, [props.file])
  if (text === null)
    return (
      <div className='flex flex-col gap-2 p-4'>
        <Skeleton className='h-4 w-full' />
        <Skeleton className='h-4 w-5/6' />
        <Skeleton className='h-4 w-2/3' />
      </div>
    )
  return (
    <pre className='p-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-foreground'>
      {text}
      {props.file.size > MAX_TEXT_PREVIEW ? '\n\n… (preview truncated)' : ''}
    </pre>
  )
}

function UnsupportedPreview(props: { filename: string; message: string }) {
  return (
    <div className='flex min-h-full flex-col items-center justify-center gap-3 p-8 text-center'>
      <FileIcon aria-hidden='true' className='size-12 text-muted-foreground' />
      <p className='text-sm font-medium text-balance'>{props.filename}</p>
      <p className='max-w-xs text-sm text-pretty text-muted-foreground'>
        {props.message}
      </p>
    </div>
  )
}

function ImagePreview(props: { filename: string; url: string; hint: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [props.url])
  if (failed)
    return (
      <UnsupportedPreview
        filename={props.filename}
        message={`This image can’t be previewed here. ${props.hint}`}
      />
    )
  return (
    <ZoomableImage
      src={props.url}
      alt={props.filename}
      contentClassName='p-3'
      imageClassName='rounded-md'
      onError={() => setFailed(true)}
    />
  )
}

function VideoPreview(props: { filename: string; url: string; hint: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [props.url])
  if (failed)
    return (
      <UnsupportedPreview
        filename={props.filename}
        message={`This video can’t be played here. ${props.hint}`}
      />
    )
  return (
    <div className='flex h-full items-center justify-center p-3'>
      <video
        src={props.url}
        controls
        playsInline
        preload='metadata'
        onError={() => setFailed(true)}
        className='max-h-full max-w-full rounded-md bg-black'
      />
    </div>
  )
}

function AudioPreview(props: { filename: string; url: string; hint: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [props.url])
  if (failed)
    return (
      <UnsupportedPreview
        filename={props.filename}
        message={`This audio file can’t be played here. ${props.hint}`}
      />
    )
  return (
    <div className='flex h-full flex-col items-center justify-center gap-4 p-6'>
      <FileIcon aria-hidden='true' className='size-12 text-muted-foreground' />
      <audio
        src={props.url}
        controls
        preload='metadata'
        onError={() => setFailed(true)}
        className='w-full'
      />
    </div>
  )
}

/** A skeleton shaped like the preview the file will get. */
export function FilePreviewSkeleton(props: { attachment: PreviewedFile | null }) {
  const kind = props.attachment
    ? attachmentPreviewKind({
        filename: props.attachment.filename,
        mimeType: props.attachment.mimeType,
      }).kind
    : 'none'
  if (kind === 'pdf')
    return (
      <div className='mx-auto flex w-full max-w-3xl flex-col gap-3 p-3'>
        <Skeleton className='aspect-[1/1.294] w-full rounded-md' />
      </div>
    )
  if (kind === 'text' || kind === 'html' || kind === 'docx')
    return (
      <div className='flex flex-col gap-2.5 p-4'>
        <Skeleton className='h-4 w-full' />
        <Skeleton className='h-4 w-11/12' />
        <Skeleton className='h-4 w-5/6' />
        <Skeleton className='h-4 w-4/5' />
        <Skeleton className='h-4 w-2/3' />
      </div>
    )
  if (kind === 'audio')
    return (
      <div className='flex h-full flex-col items-center justify-center gap-4 p-6'>
        <Skeleton className='size-12 rounded-xl' />
        <Skeleton className='h-12 w-full rounded-full' />
      </div>
    )
  if (kind === 'image' || kind === 'video')
    return (
      <div className='flex h-full items-center justify-center p-3'>
        <Skeleton className='aspect-[4/3] w-full max-w-xl rounded-md' />
      </div>
    )
  return (
    <div className='flex min-h-full flex-col items-center justify-center gap-3 p-8'>
      <Skeleton className='size-12 rounded-xl' />
      <Skeleton className='h-4 w-40' />
      <Skeleton className='h-3.5 w-56' />
    </div>
  )
}

/**
 * Previews one file by kind: zoomable image, PDF pages, video, audio, HTML or
 * Word document, or text. `hint` says what to do with a file it cannot show.
 */
export function FilePreviewBody(props: { file: File; url: string; hint: string }) {
  const { kind } = attachmentPreviewKind({
    filename: props.file.name,
    mimeType: props.file.type,
  })
  if (kind === 'image')
    return <ImagePreview filename={props.file.name} url={props.url} hint={props.hint} />
  if (kind === 'pdf') return <PdfPreview file={props.file} />
  if (kind === 'video')
    return <VideoPreview filename={props.file.name} url={props.url} hint={props.hint} />
  if (kind === 'audio')
    return <AudioPreview filename={props.file.name} url={props.url} hint={props.hint} />
  if (kind === 'html' || kind === 'docx')
    return <DocumentFramePreview file={props.file} kind={kind} />
  if (kind === 'text') return <TextPreview file={props.file} />
  return (
    <UnsupportedPreview
      filename={props.file.name}
      message={`This file type can’t be previewed here. ${props.hint}`}
    />
  )
}

/**
 * Loads the selected file for preview, typed by its name when the sender
 * labelled it generically, with an object URL that is revoked when it changes.
 */
export function useFilePreview(props: {
  attachment: PreviewedFile | null
  load: (signal: AbortSignal) => Promise<File>
}) {
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { attachment, load } = props

  useEffect(() => {
    if (!attachment) return
    const controller = new AbortController()
    setFile(null)
    setError(null)
    load(controller.signal).then(
      (loaded) => {
        const { mimeType } = resolveAttachmentMimeType({
          filename: loaded.name,
          mimeType: loaded.type,
        })
        setFile(
          mimeType === loaded.type
            ? loaded
            : new File([loaded], loaded.name, {
                type: mimeType,
                lastModified: loaded.lastModified,
              }),
        )
      },
      (reason: unknown) => {
        if (controller.signal.aborted) return
        setError(reason instanceof Error ? reason.message : String(reason))
      },
    )
    return () => controller.abort()
    // `load` changes identity on every parent render; the attachment decides a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachment, attempt])

  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  return { file, url, error, retry: () => setAttempt((value) => value + 1) }
}

/** Saves a loaded file through the browser's download. */
export function downloadFile(props: { file: File; url: string }): void {
  const anchor = document.createElement('a')
  anchor.href = props.url
  anchor.download = props.file.name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}
