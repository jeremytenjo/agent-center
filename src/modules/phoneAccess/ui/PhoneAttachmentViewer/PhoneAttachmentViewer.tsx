import { useEffect, useState } from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Loader2Icon, ShareIcon, XIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorState } from '../../../../components/ui/Ui'
import {
  downloadFile,
  FilePreviewBody,
  FilePreviewSkeleton,
  type PreviewedFile,
  useFilePreview,
} from '../../../../components/FilePreview/FilePreview'
import { formatFileSize } from '../utils/phoneFormat/phoneFormat'

export type PhoneAttachment = PreviewedFile

const shareHint = 'Use share to open it in another app or save it to Files.'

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
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  const { attachment } = props
  const { file, url, error, retry } = useFilePreview(props)
  useEffect(() => setShareError(null), [attachment])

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
    downloadFile({ file, url })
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
              <Button
                variant='outline'
                size='icon-lg'
                className='-ml-1 size-11 touch-manipulation'
                aria-label='Close preview'
              >
                <XIcon />
              </Button>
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
            <Button
              variant='outline'
              size='icon-lg'
              className='size-11 touch-manipulation'
              aria-label='Share or save file'
              disabled={!file || sharing}
              onClick={() => void share()}
            >
              {sharing ? (
                <Loader2Icon className='motion-safe:animate-spin' />
              ) : (
                <ShareIcon />
              )}
            </Button>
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
                <ErrorState message={error} onRetry={retry} />
              </div>
            ) : file && url ? (
              <FilePreviewBody file={file} url={url} hint={shareHint} />
            ) : (
              <FilePreviewSkeleton attachment={attachment} />
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
