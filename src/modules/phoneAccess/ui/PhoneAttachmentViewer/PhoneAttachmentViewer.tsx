import { useEffect, useMemo, useState } from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { FileIcon, Loader2Icon, ShareIcon, XIcon } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { formatFileSize } from '../utils/phoneFormat/phoneFormat'
import { DocumentFramePreview } from './DocumentFramePreview/DocumentFramePreview'
import { PdfPreview } from './PdfPreview/PdfPreview'
import { attachmentPreviewKind } from './utils/attachmentPreviewKind/attachmentPreviewKind'

const MAX_TEXT_PREVIEW = 1024 * 1024

export type PhoneAttachment = { filename: string; mimeType: string; size: number }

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

function AttachmentBody(props: { file: File; url: string }) {
  const { kind } = attachmentPreviewKind({
    filename: props.file.name,
    mimeType: props.file.type,
  })
  if (kind === 'image')
    return (
      <div className='flex min-h-full items-center justify-center p-3'>
        <img
          src={props.url}
          alt={props.file.name}
          className='max-h-full max-w-full rounded-md object-contain'
        />
      </div>
    )
  if (kind === 'pdf') return <PdfPreview file={props.file} />
  if (kind === 'video')
    return (
      <div className='flex min-h-full items-center justify-center p-3'>
        <video
          src={props.url}
          controls
          playsInline
          className='max-h-full w-full rounded-md'
        />
      </div>
    )
  if (kind === 'audio')
    return (
      <div className='flex min-h-full flex-col items-center justify-center gap-4 p-6'>
        <FileIcon aria-hidden='true' className='size-12 text-muted-foreground' />
        <audio src={props.url} controls className='w-full' />
      </div>
    )
  if (kind === 'html' || kind === 'docx')
    return <DocumentFramePreview file={props.file} kind={kind} />
  if (kind === 'text') return <TextPreview file={props.file} />
  return (
    <div className='flex min-h-full flex-col items-center justify-center gap-3 p-8 text-center'>
      <FileIcon aria-hidden='true' className='size-12 text-muted-foreground' />
      <p className='text-sm font-medium text-balance'>{props.file.name}</p>
      <p className='max-w-xs text-sm text-pretty text-muted-foreground'>
        This file type can’t be previewed here. Use share to open it in another app or
        save it to Files.
      </p>
    </div>
  )
}

/**
 * A full-screen attachment preview for the phone app, with a share button
 * that opens the system share sheet (Save to Files, Save Image, Open in…).
 * Where the browser cannot share files, the button downloads instead.
 */
export function PhoneAttachmentViewer(props: {
  attachment: PhoneAttachment | null
  load: (signal: AbortSignal) => Promise<File>
  onClose: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  const { attachment, load } = props

  useEffect(() => {
    if (!attachment) return
    const controller = new AbortController()
    setFile(null)
    setError(null)
    setShareError(null)
    load(controller.signal).then(
      (loaded) => setFile(loaded),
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

  const share = async (): Promise<void> => {
    if (!file || !url) return
    setShareError(null)
    if (
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      setSharing(true)
      try {
        await navigator.share({ files: [file], title: file.name })
      } catch (reason) {
        // Dismissing the share sheet rejects with AbortError; that is not a failure.
        if (!(reason instanceof DOMException && reason.name === 'AbortError'))
          setShareError(reason instanceof Error ? reason.message : String(reason))
      } finally {
        setSharing(false)
      }
      return
    }
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = file.name
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
  }

  return (
    <DialogPrimitive.Root
      open={attachment !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className='fixed inset-0 z-50 flex flex-col bg-background outline-none motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:slide-in-from-bottom-4'
        >
          <header className='flex shrink-0 items-center gap-2 border-b bg-background pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pr-[max(env(safe-area-inset-right,0px),0.75rem)] pb-3 pl-[max(env(safe-area-inset-left,0px),0.75rem)]'>
            <DialogPrimitive.Close asChild>
              <GlassButton
                size='md'
                icon={<XIcon />}
                aria-label='Close preview'
                className='-ml-1 size-11 touch-manipulation !px-0'
              />
            </DialogPrimitive.Close>
            <div className='flex min-w-0 flex-1 flex-col justify-center'>
              <DialogPrimitive.Title className='truncate text-base leading-tight font-semibold tracking-tight'>
                {attachment?.filename ?? 'Attachment'}
              </DialogPrimitive.Title>
              {attachment && attachment.size > 0 ? (
                <p className='truncate text-xs text-muted-foreground'>
                  {formatFileSize({ bytes: attachment.size }).label}
                </p>
              ) : null}
            </div>
            <GlassButton
              size='md'
              icon={
                sharing ? (
                  <Loader2Icon className='motion-safe:animate-spin' />
                ) : (
                  <ShareIcon />
                )
              }
              aria-label='Share or save file'
              disabled={!file || sharing}
              className='size-11 touch-manipulation !px-0'
              onClick={() => void share()}
            />
          </header>

          {shareError ? (
            <p
              role='alert'
              className='shrink-0 border-b border-destructive/25 bg-destructive/10 px-4 py-2 text-xs text-pretty text-destructive'
            >
              {shareError}
            </p>
          ) : null}

          <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom,0px)]'>
            {error ? (
              <div className='p-4'>
                <ErrorState
                  message={error}
                  onRetry={() => setAttempt((value) => value + 1)}
                />
              </div>
            ) : file && url ? (
              <AttachmentBody file={file} url={url} />
            ) : (
              <div className='flex flex-col gap-3 p-3'>
                <Skeleton className='aspect-[1/1.294] w-full rounded-md' />
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
