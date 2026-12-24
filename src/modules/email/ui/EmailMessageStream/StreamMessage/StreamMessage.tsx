import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react'

import { cn } from 'cn'
import type { EmailMessage } from '../../../../../schemas/email.schema'
import { EmailAttachments } from '../../EmailAttachments/EmailAttachments'
import { EmailContactAvatar } from '../../EmailContactAvatar/EmailContactAvatar'
import { useEmailShell } from '../../emailData/emailData'
import { EmailMessageBody } from '../../EmailMessageBody/EmailMessageBody'
import { splitQuotedHtml } from '../../utils/splitQuotedHtml/splitQuotedHtml'
import { formatEmailDate, formatSenderName } from '../../utils/emailApi/emailApi'
import {
  extractEmailAddress,
  formatMessageTimestamp,
  isOutgoingMessage,
  shouldShowTimeDivider,
  splitQuotedBody,
} from '../../utils/messageFormatting/messageFormatting'
import type { OpenedEmailAttachment } from '../EmailMessageStream'

/** A message's card: its body, the quoted text toggle and its attachments. */
function MessageCard(props: {
  accountId: string
  threadId: string
  message: EmailMessage
  outgoing: boolean
  senderName: string
  mainText: string
  quotedText: string
  quoteOpen: boolean
  onToggleQuote: () => void
  onOpenAttachment: (attachment: OpenedEmailAttachment) => void
}) {
  const { message, mainText, quotedText } = props
  const { touch } = useEmailShell()
  const hasHtml = Boolean(message.html || message.rawMime)
  // A reply's HTML carries the whole thread below it; show only the
  // new part until the person opens the quoted text.
  const htmlSplit = message.html
    ? splitQuotedHtml({ html: message.html })
    : { mainHtml: '', hasQuote: false }
  const hasQuote = hasHtml ? htmlSplit.hasQuote : Boolean(quotedText)
  return (
    <article
      data-direction={props.outgoing ? 'outgoing' : 'incoming'}
      className='flex w-full min-w-0 flex-col gap-2 rounded-xl bg-secondary p-1.5 text-sm leading-relaxed text-pretty text-secondary-foreground'
    >
      <EmailMessageBody
        html={htmlSplit.hasQuote && !props.quoteOpen ? htmlSplit.mainHtml : message.html}
        rawMime={message.rawMime}
        text={mainText}
        fallback='(empty message)'
        light
        title={`Email from ${props.senderName}`}
      />

      {hasQuote && (
        <div className='flex flex-col gap-1.5'>
          <button
            type='button'
            onClick={props.onToggleQuote}
            className='inline-flex w-fit items-center gap-1 rounded-full bg-background/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-opacity hover:opacity-100'
          >
            {props.quoteOpen ? (
              <>
                <ChevronUpIcon className='size-3' />
                Hide quoted text
              </>
            ) : (
              <>
                <ChevronDownIcon className='size-3' />
                Show quoted text
              </>
            )}
          </button>
          {props.quoteOpen && !hasHtml && (
            <div className='whitespace-pre-wrap break-words border-l-2 border-border pl-2.5 text-xs leading-relaxed opacity-85'>
              {quotedText}
            </div>
          )}
        </div>
      )}

      {message.attachments.length > 0 && (
        <EmailAttachments
          accountId={props.accountId}
          threadId={props.threadId}
          messageId={message.id}
          attachments={message.attachments}
          touch={touch}
          onOpen={(index) => {
            const file = message.attachments[index]
            if (file)
              props.onOpenAttachment({
                ...file,
                messageId: message.id,
                index,
              })
          }}
        />
      )}
    </article>
  )
}

/**
 * One message in the stream: a time divider when a while passed, the sender's
 * header unless the previous message was theirs too, the card and its details.
 */
export function StreamMessage(props: {
  accountId: string
  threadId: string
  message: EmailMessage
  previous: EmailMessage | undefined
  first: boolean
  accountEmail?: string
  contactPhotoEmails?: ReadonlySet<string>
  quoteOpen: boolean
  detailsOpen: boolean
  onToggleQuote: () => void
  onToggleDetails: () => void
  onOpenAttachment: (attachment: OpenedEmailAttachment) => void
}) {
  const { message, previous } = props

  const { outgoing } = isOutgoingMessage({
    message,
    accountEmail: props.accountEmail,
  })
  const { show: showDivider } = shouldShowTimeDivider({
    previousDate: previous?.date,
    currentDate: message.date,
  })
  const senderEmail = extractEmailAddress({ raw: message.from }).email
  const prevSenderEmail = previous
    ? extractEmailAddress({ raw: previous.from }).email
    : ''
  // Back-to-back messages from one sender share the header above the first.
  const sameGroupAsPrevious = !showDivider && senderEmail === prevSenderEmail

  const { name: senderName } = formatSenderName({ from: message.from })
  const senderHasPhoto = Boolean(
    senderEmail && props.contactPhotoEmails?.has(senderEmail),
  )
  const { label: dividerLabel } = formatMessageTimestamp({
    date: message.date,
  })
  const { label: shortDate } = formatEmailDate({ date: message.date })

  const rawBody = message.body || message.snippet || '(empty message)'
  const { mainText, quotedText } = splitQuotedBody({ body: rawBody })
  const detailsOpen = props.detailsOpen

  return (
    <div
      className={cn('flex flex-col', !sameGroupAsPrevious && !props.first && 'mt-2.5')}
    >
      {showDivider && dividerLabel && (
        <div className='my-3 flex items-center justify-center'>
          <span className='rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground'>
            {dividerLabel}
          </span>
        </div>
      )}

      {/* Every message, sent or received, is a card under its sender. */}
      <div className='mb-1 flex items-center justify-between gap-2 px-0.5'>
        <div className='flex min-w-0 items-center gap-1.5'>
          {!sameGroupAsPrevious ? (
            <>
              <EmailContactAvatar
                accountId={props.accountId}
                name={senderName}
                email={senderEmail}
                hasPhoto={senderHasPhoto}
                size='sm'
              />
              <span className='truncate text-[11px] font-medium text-muted-foreground'>
                {senderName}
              </span>
            </>
          ) : null}
        </div>
        <button
          type='button'
          onClick={props.onToggleDetails}
          aria-expanded={detailsOpen}
          title='Show message details'
          className='shrink-0 text-[10px] tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground'
        >
          {shortDate}
        </button>
      </div>

      <MessageCard
        accountId={props.accountId}
        threadId={props.threadId}
        message={message}
        outgoing={outgoing}
        senderName={senderName}
        mainText={mainText}
        quotedText={quotedText}
        quoteOpen={props.quoteOpen}
        onToggleQuote={props.onToggleQuote}
        onOpenAttachment={props.onOpenAttachment}
      />

      {detailsOpen && (
        <p className='mt-1 pl-1 text-left text-[11px] text-muted-foreground'>
          From: {message.from} · To: {message.to || 'me'}
          {message.cc ? ` · Cc: ${message.cc}` : ''}
        </p>
      )}
    </div>
  )
}
