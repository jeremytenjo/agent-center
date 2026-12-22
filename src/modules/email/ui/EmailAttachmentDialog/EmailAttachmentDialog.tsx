import { DownloadIcon } from 'lucide-react'
import { NativeShareButton } from '@agent-center/components/ui/NativeShareButton/NativeShareButton'

import {
  downloadFile,
  FilePreviewBody,
  FilePreviewSkeleton,
  type PreviewedFile,
  useFilePreview,
} from '@agent-center/modules/workspace/ui/FilePreview/FilePreview'
import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { ErrorState } from '../../../../components/ui/Ui'
import { formatAttachmentSize } from '../utils/emailApi/emailApi'

const downloadHint = 'Download it to open it in another app.'

/**
 * Previews an email attachment, with download and native sharing when supported.
 */
export function EmailAttachmentDialog(props: {
  attachment: PreviewedFile | null
  load: (signal: AbortSignal) => Promise<File>
  onClose: () => void
}) {
  const { file, url, error, retry } = useFilePreview(props)
  const { attachment } = props
  return (
    <Dialog
      open={attachment !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent
        className='flex h-[85vh] flex-col gap-3 sm:max-w-4xl'
        // Escape closes the preview only; the email client's Escape shortcut
        // would otherwise also close the open email.
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        <DialogHeader className='flex-row items-center gap-3 pr-8'>
          <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
            <DialogTitle className='truncate'>
              {attachment?.filename ?? 'Attachment'}
            </DialogTitle>
            <DialogDescription>
              {attachment && attachment.size > 0
                ? formatAttachmentSize({ bytes: attachment.size }).label
                : 'Email attachment'}
            </DialogDescription>
          </div>
          {file ? (
            <NativeShareButton label='Share attachment' data={{ files: [file] }} />
          ) : null}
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
            <FilePreviewBody file={file} url={url} hint={downloadHint} />
          ) : (
            <FilePreviewSkeleton attachment={attachment} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
