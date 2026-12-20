import { useState } from 'react'
import { NativeShareButton } from '../../../../components/NativeShareButton/NativeShareButton'
import { globalPageHref } from '../../../../lib/host/gatewayScope'
import { ArrowLeftIcon } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { cn } from '../../../../lib/utils'
import type { EmailMessage } from '../../../../schemas/email.schema'
import { EmailAttachmentDialog } from '../EmailAttachmentDialog/EmailAttachmentDialog'
import { EmailThreadAttachmentsDialog } from '../EmailThreadAttachmentsDialog/EmailThreadAttachmentsDialog'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import {
  EmailMessageStream,
  type OpenedEmailAttachment,
} from '../EmailMessageStream/EmailMessageStream'
import {
  emailThreadActions,
  EmailReplyComposer,
} from '../EmailThreadParts/EmailThreadParts'
import type { EmailThread } from '../useEmailThread/useEmailThread'
import { formatSenderName, loadEmailAttachment } from '../utils/emailApi/emailApi'
import {
  extractEmailAddress,
  isOutgoingMessage,
} from '../utils/messageFormatting/messageFormatting'

/** The person a thread is with: its latest incoming sender, else its first sender. */
export function threadPartner(props: {
  messages: EmailMessage[]
  fallbackFrom?: string
  accountEmail?: string
}): { name: string; email: string } {
  const latestIncoming = [...props.messages]
    .reverse()
    .find(
      (message) =>
        !isOutgoingMessage({ message, accountEmail: props.accountEmail }).outgoing,
    )
  const from = latestIncoming?.from ?? props.fallbackFrom ?? props.messages[0]?.from ?? ''
  return {
    name: formatSenderName({ from }).name,
    email: extractEmailAddress({ raw: from }).email,
  }
}

/** Loads the attachment a stream opened, for either shell's previewer. */
export const loadOpenedAttachment =
  (props: {
    accountId: string
    threadId: string
    attachment: OpenedEmailAttachment | null
  }) =>
  async (signal: AbortSignal): Promise<File> => {
    if (!props.attachment) throw new Error('No attachment selected.')
    const { file } = await loadEmailAttachment({
      accountId: props.accountId,
      threadId: props.threadId,
      messageId: props.attachment.messageId,
      index: props.attachment.index,
      filename: props.attachment.filename,
      mimeType: props.attachment.mimeType,
      signal,
    })
    return file
  }

/** The desktop reading pane: the shared thread with a header toolbar and reply field. */
export function EmailThreadView(props: {
  accountId: string
  accountEmail?: string
  contactPhotoEmails?: ReadonlySet<string>
  thread: EmailThread
  threadId: string
  replyFocusTrigger: number
  onBack?: () => void
}) {
  const { thread } = props
  const [preview, setPreview] = useState<OpenedEmailAttachment | null>(null)
  const partner = threadPartner({
    messages: thread.messages,
    fallbackFrom: thread.summary?.from,
    accountEmail: props.accountEmail,
  })
  const count = thread.summary?.messageCount ?? thread.messages.length

  return (
    <section
      aria-label='Email thread'
      className='flex h-full min-h-0 flex-col bg-background'
    >
      <div className='flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 py-2.5 sm:gap-3 sm:px-4'>
        <div className='flex min-w-0 items-center gap-2.5'>
          {props.onBack ? (
            <Button
              size='icon-sm'
              variant='ghost'
              onClick={props.onBack}
              aria-label='Back to inbox'
              title='Back to inbox (Esc)'
              className='shrink-0 @[720px]:hidden'
            >
              <ArrowLeftIcon className='size-4' />
            </Button>
          ) : null}
          <EmailContactAvatar
            accountId={props.accountId}
            name={partner.name}
            email={partner.email}
            hasPhoto={Boolean(
              partner.email && props.contactPhotoEmails?.has(partner.email),
            )}
            size='md'
          />
          <div className='min-w-0'>
            <div className='flex items-center gap-2'>
              <h2 className='truncate text-sm font-semibold text-foreground'>
                {partner.name}
              </h2>
              {count > 1 ? (
                <Badge variant='secondary' className='h-4 px-1.5 text-[10px] font-normal'>
                  {count}
                </Badge>
              ) : null}
            </div>
            <p className='truncate text-xs text-muted-foreground'>
              {thread.summary?.subject || '(No subject)'}
            </p>
          </div>
        </div>

        <div className='flex shrink-0 items-center gap-0.5 sm:gap-1'>
          <EmailThreadAttachmentsDialog
            messages={thread.messages}
            load={(attachment, signal) =>
              loadOpenedAttachment({
                accountId: props.accountId,
                threadId: props.threadId,
                attachment,
              })(signal)
            }
          />
          {typeof window !== 'undefined' ? (
            <NativeShareButton
              label='Share email link'
              data={{
                title: thread.summary?.subject || 'Email',
                url: new URL(
                  globalPageHref(
                    `#/email/${encodeURIComponent(props.accountId)}?thread=${encodeURIComponent(props.threadId)}`,
                  ),
                  window.location.href,
                ).href,
              }}
            />
          ) : null}
          {emailThreadActions(thread).map((action) => (
            <Button
              key={action.id}
              size='icon-sm'
              variant='ghost'
              onClick={action.onSelect}
              disabled={action.busy}
              aria-label={action.label}
              title={action.title}
              className={cn(action.destructive && 'hover:text-destructive')}
            >
              {action.icon}
            </Button>
          ))}
        </div>
      </div>

      {thread.actionError ? (
        <p role='alert' className='shrink-0 px-4 pt-2 text-xs text-destructive'>
          {thread.actionError}
        </p>
      ) : null}

      <EmailMessageStream
        accountId={props.accountId}
        threadId={props.threadId}
        messages={thread.messages}
        accountEmail={props.accountEmail}
        contactPhotoEmails={props.contactPhotoEmails}
        loading={thread.loading}
        error={thread.error}
        onOpenAttachment={setPreview}
      />

      <div className='shrink-0 border-t border-border bg-background px-4 py-3 @[540px]:px-6'>
        <EmailReplyComposer
          key={`${props.accountId}:${props.threadId}`}
          accountId={props.accountId}
          threadId={props.threadId}
          recipientName={partner.name}
          focusTrigger={props.replyFocusTrigger}
          onReply={thread.reply}
        />
      </div>
      <EmailAttachmentDialog
        attachment={preview}
        onClose={() => setPreview(null)}
        load={loadOpenedAttachment({
          accountId: props.accountId,
          threadId: props.threadId,
          attachment: preview,
        })}
      />
    </section>
  )
}
