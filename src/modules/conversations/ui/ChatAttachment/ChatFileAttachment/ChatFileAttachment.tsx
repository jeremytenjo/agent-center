import { useMemo, useState } from 'react'
import { DownloadIcon, PaperclipIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { ErrorState } from '../../../../../components/ui/Ui'
import { usePhoneLayout } from '../../../../../utils/host/host/usePhoneLayout'
import { NativeAttachmentShareButton } from '../../../../../components/ui/NativeShareButton/NativeAttachmentShareButton'
import {
  downloadFile,
  FilePreviewBody,
  FilePreviewSkeleton,
  type PreviewedFile,
  useFilePreview,
} from '../../../../workspace/ui/FilePreview/FilePreview'

const chipClass =
  'inline-flex w-fit items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-1 text-xs text-muted-foreground hover:text-foreground'

/** Previews a chat attachment fetched from its URL, with a Download action. */
function ChatFileDialog(props: {
  src: string
  attachment: PreviewedFile | null
  onClose: () => void
}) {
  const { attachment } = props
  const { file, url, error, retry } = useFilePreview({
    attachment,
    load: async (signal) => {
      const name = attachment?.filename ?? 'attachment'
      const response = await fetch(props.src, { signal })
      if (!response.ok) throw new Error(`Could not load ${name}.`)
      const blob = await response.blob()
      return new File([blob], name, { type: blob.type })
    },
  })
  return (
    <Dialog
      open={attachment !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent className='flex h-[85vh] flex-col gap-3 sm:max-w-4xl'>
        <DialogHeader className='flex-row items-center gap-3 pr-8'>
          <div className='flex min-w-0 flex-1 flex-col gap-0.5 text-left'>
            <DialogTitle className='truncate'>
              {attachment?.filename ?? 'Attachment'}
            </DialogTitle>
            <DialogDescription>Chat attachment</DialogDescription>
          </div>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={!file || !url}
            onClick={() => {
              if (file && url) downloadFile({ file, url })
            }}
          >
            <DownloadIcon />
            Download
          </Button>
        </DialogHeader>
        <div className='min-h-0 flex-1 overflow-y-auto rounded-md border bg-background'>
          {error ? (
            <div className='p-4'>
              <ErrorState message={error} onRetry={retry} />
            </div>
          ) : file && url ? (
            <FilePreviewBody
              file={file}
              url={url}
              hint='Download it to open it in another app.'
            />
          ) : (
            <FilePreviewSkeleton attachment={attachment} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * A chat attachment that is neither an image nor a video. A phone hands the
 * link to its browser, which previews the file itself; elsewhere it opens the
 * in-app preview that email attachments and workspace files use.
 */
export function ChatFileAttachment(props: { src: string; name: string }) {
  const phone = usePhoneLayout()
  const [open, setOpen] = useState(false)
  const attachment = useMemo<PreviewedFile>(
    () => ({ filename: props.name, mimeType: '', size: 0 }),
    [props.name],
  )
  return (
    <span className='inline-flex items-center gap-1'>
      {phone ? (
        <a href={props.src} target='_blank' rel='noreferrer' className={chipClass}>
          <PaperclipIcon aria-hidden='true' className='size-3' />
          {props.name}
        </a>
      ) : (
        <button
          type='button'
          onClick={() => setOpen(true)}
          aria-label={`Open attachment ${props.name}`}
          className={chipClass}
        >
          <PaperclipIcon aria-hidden='true' className='size-3' />
          {props.name}
        </button>
      )}
      <NativeAttachmentShareButton key={props.src} url={props.src} name={props.name} />
      {phone ? null : (
        <ChatFileDialog
          key={props.src}
          src={props.src}
          attachment={open ? attachment : null}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  )
}
