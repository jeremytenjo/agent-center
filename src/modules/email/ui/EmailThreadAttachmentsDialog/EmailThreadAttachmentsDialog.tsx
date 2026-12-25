import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DownloadIcon,
  FileIcon,
  Loader2Icon,
  PaperclipIcon,
  RotateCwIcon,
  Share2Icon,
} from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../components/ui/dialog'
import {
  downloadFile,
  useFilePreview,
} from '../../../workspace/ui/FilePreview/FilePreview'
import {
  canShareFile,
  nativeFileShareAvailable,
  shareNativeFile,
} from '../../../../utils/host/nativeFileShare/nativeFileShare'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import type { EmailMessage } from '../../../../schemas/email.schema'
import type { OpenedEmailAttachment } from '../EmailMessageStream/EmailMessageStream'
import {
  formatAttachmentSize,
  formatEmailDate,
  formatSenderName,
} from '../utils/emailApi/emailApi'

type ThreadAttachment = OpenedEmailAttachment & { sender: string; date: string }

function AttachmentRow(props: {
  attachment: ThreadAttachment
  load: (signal: AbortSignal) => Promise<File>
}) {
  const { attachment } = props
  const row = useRef<HTMLLIElement>(null)
  const [visible, setVisible] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  useEffect(() => {
    if (!row.current || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    })
    observer.observe(row.current)
    return () => observer.disconnect()
  }, [])
  // Prepare visible files before the tap, since Web Share requires a current
  // user gesture. Each row keeps its original message id and attachment index.
  const metadata = useMemo(
    () => ({
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      size: attachment.size,
    }),
    [attachment.filename, attachment.mimeType, attachment.size],
  )
  const { file, url, error, retry } = useFilePreview({
    attachment: visible ? metadata : null,
    load: props.load,
  })
  const shareable = file ? canShareFile({ file }) : nativeFileShareAvailable()
  const action = shareable ? 'Share' : 'Download'
  // Outside the phone layout a file can be saved as well as shared.
  const alsoDownload = shareable && !usePhoneLayout()
  const download = () => {
    if (file && url) downloadFile({ file, url })
  }
  const activate = async () => {
    if (!file || sharing) return
    setShareError(null)
    setSharing(true)
    try {
      if (shareable) await shareNativeFile({ file })
      else download()
    } catch (reason) {
      if ((reason as { name?: string } | null)?.name !== 'AbortError')
        setShareError('Could not share this file. Try again.')
    } finally {
      setSharing(false)
    }
  }
  return (
    <li ref={row} className='flex items-center gap-3 rounded-lg border bg-card p-3'>
      <FileIcon aria-hidden='true' className='size-5 shrink-0 text-muted-foreground' />
      <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <p className='truncate font-medium' title={attachment.filename}>
          {attachment.filename}
        </p>
        <p className='truncate text-xs text-muted-foreground'>
          {[
            attachment.size > 0
              ? formatAttachmentSize({ bytes: attachment.size }).label
              : null,
            attachment.sender,
            attachment.date ? formatEmailDate({ date: attachment.date }).label : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {error || shareError ? (
          <ErrorMessage size='sm' message={error ?? shareError} className='mt-1' />
        ) : null}
      </div>
      {error ? (
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={retry}
          aria-label={`Retry ${attachment.filename}`}
        >
          <RotateCwIcon />
          Retry
        </Button>
      ) : (
        <div className='flex shrink-0 gap-2'>
          {alsoDownload ? (
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={!file || !url}
              aria-label={`Download ${attachment.filename}`}
              onClick={download}
            >
              <DownloadIcon />
              Download
            </Button>
          ) : null}
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={!file || sharing}
            aria-label={`${action} ${attachment.filename}`}
            onClick={() => void activate()}
          >
            {!file || sharing ? (
              <Loader2Icon className='motion-safe:animate-spin' />
            ) : shareable ? (
              <Share2Icon />
            ) : (
              <DownloadIcon />
            )}
            {action}
          </Button>
        </div>
      )}
    </li>
  )
}

/** A single list of all files sent and received in the email thread. */
export function EmailThreadAttachmentsDialog(props: {
  messages: EmailMessage[]
  load: (attachment: OpenedEmailAttachment, signal: AbortSignal) => Promise<File>
}) {
  const attachments = props.messages.flatMap((message) =>
    message.attachments.map((attachment, index) => ({
      ...attachment,
      index,
      messageId: message.id,
      sender: formatSenderName({ from: message.from }).name,
      date: message.date,
    })),
  )
  if (attachments.length === 0) return null

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant='ghost'
          size='icon-sm'
          type='button'
          aria-label='Attachments'
          title={`Attachments (${attachments.length})`}
        >
          <PaperclipIcon />
        </Button>
      </DialogTrigger>
      <DialogContent
        className='flex max-h-[85dvh] flex-col gap-3 sm:max-w-lg'
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        <DialogHeader className='pr-8'>
          <DialogTitle>Attachments</DialogTitle>
          <DialogDescription>
            {attachments.length === 1
              ? '1 attachment'
              : `${attachments.length} attachments`}{' '}
            in this conversation
          </DialogDescription>
        </DialogHeader>
        <ul
          className='flex min-h-0 flex-col gap-2 overflow-y-auto'
          aria-label='Conversation attachments'
        >
          {attachments.map((attachment) => (
            <AttachmentRow
              key={`${attachment.messageId}:${attachment.index}`}
              attachment={attachment}
              load={(signal) => props.load(attachment, signal)}
            />
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
