import { useState, type CSSProperties } from 'react'
import { ArrowLeftIcon } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { useHeightRef } from '../../../../app/shells/PhoneLayout/PhoneHeaderSlot'
import { PHONE_FLOATING_BAR } from '../../../../app/shells/PhoneLayout/phoneInsets'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import type { EmailMessage } from '../../../../schemas/email.schema'
import { resolveReplyRecipients } from '../../core/replyRecipients/replyRecipients'
import { EmailAttachmentDialog } from '../EmailAttachmentDialog/EmailAttachmentDialog'
import { EmailComposeDialog } from '../EmailComposeDialog/EmailComposeDialog'
import { EmailThreadAttachmentsDialog } from '../EmailThreadAttachmentsDialog/EmailThreadAttachmentsDialog'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import { EmailThreadMoreMenu } from '../EmailThreadMoreMenu/EmailThreadMoreMenu'
import { notifyEmailChanged, useEmailShell } from '../emailData/emailData'
import { formatForwardedEmail } from '../utils/formatForwardedEmail/formatForwardedEmail'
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

/** Who the thread is with, its message count and subject, with a back button. */
function ThreadHeading(props: {
  accountId: string
  partner: { name: string; email: string }
  hasPhoto: boolean
  count: number
  subject?: string
  onBack?: () => void
}) {
  return (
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
        name={props.partner.name}
        email={props.partner.email}
        hasPhoto={props.hasPhoto}
        size='md'
      />
      <div className='min-w-0'>
        <div className='flex items-center gap-2'>
          <h2 className='truncate text-sm font-semibold text-foreground'>
            {props.partner.name}
          </h2>
          {props.count > 1 ? (
            <Badge variant='secondary' className='h-4 px-1.5 text-[10px] font-normal'>
              {props.count}
            </Badge>
          ) : null}
        </div>
        <p className='truncate text-xs text-muted-foreground'>
          {props.subject || '(No subject)'}
        </p>
      </div>
    </div>
  )
}

function resolveThreadReplyOptions(props: {
  messages: EmailMessage[]
  accountEmail?: string
  fallbackFrom?: string
  fallbackParticipants?: readonly string[]
}): { replyAllNames: string[]; replyNames: string[] } {
  const shared = {
    messages: props.messages,
    ...(props.accountEmail ? { accountEmail: props.accountEmail } : {}),
    ...(props.fallbackFrom ? { fallbackFrom: props.fallbackFrom } : {}),
    ...(props.fallbackParticipants
      ? { fallbackParticipants: props.fallbackParticipants }
      : {}),
  }
  return {
    replyAllNames: resolveReplyRecipients({ ...shared, mode: 'reply-all' })
      .recipientNames,
    replyNames: resolveReplyRecipients({ ...shared, mode: 'reply' }).recipientNames,
  }
}

function ThreadToolbar(props: {
  accountId: string
  threadId: string
  thread: EmailThread
  onForward: () => void
}) {
  return (
    <div className='flex shrink-0 items-center gap-0.5 sm:gap-1'>
      <EmailThreadAttachmentsDialog
        messages={props.thread.messages}
        load={(attachment, signal) =>
          loadOpenedAttachment({
            accountId: props.accountId,
            threadId: props.threadId,
            attachment,
          })(signal)
        }
      />
      {emailThreadActions(props.thread).map((action) => (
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
      <EmailThreadMoreMenu thread={props.thread} onForward={props.onForward} />
    </div>
  )
}

function ForwardEmailDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountId: string
  accountEmail?: string
  threadId: string
  thread: EmailThread
  onSent: () => void
}) {
  if (!props.open) return null
  const forwarded = formatForwardedEmail({
    messages: props.thread.messages,
    summary: props.thread.summary,
  })
  return (
    <EmailComposeDialog
      key={`forward:${props.accountId}:${props.threadId}`}
      open={props.open}
      onOpenChange={props.onOpenChange}
      accountId={props.accountId}
      accountLabel={props.accountEmail || props.accountId}
      {...(props.accountEmail ? { accountEmail: props.accountEmail } : {})}
      title='Forward email'
      draftScope={`email-forward:${props.accountId}:${props.threadId}`}
      initialSubject={forwarded.subject}
      initialBody={forwarded.body}
      onSent={props.onSent}
    />
  )
}

/**
 * The reading pane: the shared thread with a header toolbar and reply field.
 * On a phone the toolbar and the reply field float, translucent, over the
 * messages, which scroll underneath them.
 */
export function EmailThreadView(props: {
  accountId: string
  accountEmail?: string
  contactPhotoEmails?: ReadonlySet<string>
  thread: EmailThread
  threadId: string
  replyFocusTrigger: number
  onBack?: () => void
  onStatus?: (message: string) => void
}) {
  const { thread } = props
  const shell = useEmailShell()
  const [preview, setPreview] = useState<OpenedEmailAttachment | null>(null)
  const [forwardOpen, setForwardOpen] = useState(false)
  const partner = threadPartner({
    messages: thread.messages,
    fallbackFrom: thread.summary?.from,
    accountEmail: props.accountEmail,
  })
  const { replyAllNames, replyNames } = resolveThreadReplyOptions({
    messages: thread.messages,
    accountEmail: props.accountEmail,
    fallbackFrom: thread.summary?.from,
    fallbackParticipants: thread.summary?.participants,
  })
  const count = thread.summary?.messageCount ?? thread.messages.length
  const phone = usePhoneLayout()
  const [topHeight, setTopHeight] = useState<number | null>(null)
  const [bottomHeight, setBottomHeight] = useState<number | null>(null)
  const topRef = useHeightRef(setTopHeight)
  const bottomRef = useHeightRef(setBottomHeight)
  const bars = {
    '--thread-top-bar': `${topHeight ?? 64}px`,
    '--thread-bottom-bar': `${bottomHeight ?? 72}px`,
  } as CSSProperties

  return (
    <section
      aria-label='Email thread'
      // Tells the phone layout this pane clears its own status bar and home indicator.
      data-phone-scroll-under={phone ? '' : undefined}
      style={phone ? bars : undefined}
      className='relative flex h-full min-h-0 flex-col bg-background'
    >
      <div
        ref={phone ? topRef : undefined}
        className={cn(
          phone
            ? 'absolute inset-x-0 top-0 z-20 border-b border-border/60 pt-[calc(var(--phone-top-inset)+1.5rem)]'
            : 'contents',
          phone && PHONE_FLOATING_BAR,
        )}
      >
        <div
          className={cn(
            'flex shrink-0 items-center justify-between gap-2 px-2 py-2.5 sm:gap-3 sm:px-4',
            !phone && 'border-b border-border',
          )}
        >
          <ThreadHeading
            accountId={props.accountId}
            partner={partner}
            hasPhoto={Boolean(
              partner.email && props.contactPhotoEmails?.has(partner.email),
            )}
            count={count}
            subject={thread.summary?.subject}
            onBack={props.onBack}
          />

          <ThreadToolbar
            accountId={props.accountId}
            threadId={props.threadId}
            thread={thread}
            onForward={() => setForwardOpen(true)}
          />
        </div>

        {thread.actionError ? (
          <div className='shrink-0 px-4 pt-2'>
            <ErrorMessage size='sm' message={thread.actionError} />
          </div>
        ) : null}
      </div>

      <EmailMessageStream
        accountId={props.accountId}
        threadId={props.threadId}
        messages={thread.messages}
        accountEmail={props.accountEmail}
        contactPhotoEmails={props.contactPhotoEmails}
        loading={thread.loading}
        error={thread.error}
        onOpenAttachment={setPreview}
        className={cn(
          phone &&
            'pt-[calc(var(--thread-top-bar)+0.75rem)] pb-[calc(var(--thread-bottom-bar)+0.75rem)]',
        )}
      />

      <div
        ref={phone ? bottomRef : undefined}
        className={cn(
          'shrink-0 px-4 pt-3 @[540px]:px-6',
          // On a phone only the reply field floats; the messages show around it.
          phone
            ? 'absolute inset-x-0 bottom-0 z-20 pb-[calc(var(--phone-bottom-inset,0px)+0.75rem)]'
            : 'border-t border-border bg-background pb-3',
        )}
      >
        <EmailReplyComposer
          key={`${props.accountId}:${props.threadId}`}
          accountId={props.accountId}
          threadId={props.threadId}
          recipientName={partner.name}
          replyAllRecipients={replyAllNames}
          replyRecipients={replyNames}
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
      <ForwardEmailDialog
        open={forwardOpen}
        onOpenChange={setForwardOpen}
        accountId={props.accountId}
        accountEmail={props.accountEmail}
        threadId={props.threadId}
        thread={thread}
        onSent={() => {
          props.onStatus?.('Email forwarded')
          notifyEmailChanged({ scope: shell.scope })
        }}
      />
    </section>
  )
}
