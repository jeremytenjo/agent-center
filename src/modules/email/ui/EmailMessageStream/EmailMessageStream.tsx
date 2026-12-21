import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react'

import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from '../../../../lib/utils'
import type { EmailMessage } from '../../../../schemas/email.schema'
import { EmailAttachments } from '../EmailAttachments/EmailAttachments'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import { useEmailShell } from '../emailData/emailData'
import { EmailMessageBody } from '../EmailMessageBody/EmailMessageBody'
import { splitQuotedHtml } from '../utils/splitQuotedHtml/splitQuotedHtml'
import { formatEmailDate, formatSenderName } from '../utils/emailApi/emailApi'
import {
  extractEmailAddress,
  formatMessageTimestamp,
  isOutgoingMessage,
  shouldShowTimeDivider,
  splitQuotedBody,
} from '../utils/messageFormatting/messageFormatting'

/** An attachment the person chose to preview, with where it lives. */
export type OpenedEmailAttachment = EmailMessage['attachments'][number] & {
  messageId: string
  index: number
}

/**
 * A thread's messages as a text-message conversation, in every shell: left and
 * right bubbles, grouped senders, time dividers, collapsible quoted replies,
 * per-message details and attachments. It scrolls itself to the latest message.
 */
export function EmailMessageStream(props: {
  accountId: string
  threadId: string
  messages: EmailMessage[]
  accountEmail?: string
  contactPhotoEmails?: ReadonlySet<string>
  loading: boolean
  error: string | null
  onOpenAttachment: (attachment: OpenedEmailAttachment) => void
  className?: string
  /** Wraps the messages inside the scroller (the phone adds pull to refresh). */
  wrap?: (content: ReactNode, scrollRef: RefObject<HTMLDivElement | null>) => ReactNode
}) {
  const { touch } = useEmailShell()
  const [expandedQuotes, setExpandedQuotes] = useState<Set<string>>(new Set())
  const [expandedDetails, setExpandedDetails] = useState<Set<string>>(new Set())
  const streamRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setExpandedQuotes(new Set())
    setExpandedDetails(new Set())
  }, [props.threadId])

  useEffect(() => {
    const stream = streamRef.current
    if (stream) stream.scrollTop = stream.scrollHeight
  }, [props.threadId, props.messages.length])

  const toggle =
    (set: (update: (previous: Set<string>) => Set<string>) => void) =>
    (messageId: string): void =>
      set((previous) => {
        const next = new Set(previous)
        if (next.has(messageId)) next.delete(messageId)
        else next.add(messageId)
        return next
      })
  const toggleQuote = toggle(setExpandedQuotes)
  const toggleDetails = toggle(setExpandedDetails)

  return (
    <div
      ref={streamRef}
      className={cn(
        'min-h-0 flex-1 overflow-y-auto overscroll-y-contain',
        touch ? 'px-3 py-3' : 'px-2.5 py-3 @[540px]:px-5',
        props.className,
      )}
    >
      {(props.wrap ?? ((content: ReactNode) => content))(
        <div className='flex w-full flex-col gap-1'>
          {props.error ? (
            <p role='alert' className='py-6 text-center text-sm text-destructive'>
              {props.error}
            </p>
          ) : props.loading && props.messages.length === 0 ? (
            <div
              role='status'
              aria-label='Loading conversation'
              className='flex flex-col gap-3 py-2'
            >
              <Skeleton className='h-14 w-3/5 rounded-[18px]' />
              <Skeleton className='ml-auto h-12 w-2/5 rounded-[18px]' />
              <Skeleton className='h-16 w-2/3 rounded-[18px]' />
            </div>
          ) : !props.loading && props.messages.length === 0 ? (
            <p className='p-8 text-center text-sm text-muted-foreground'>
              No messages in this conversation.
            </p>
          ) : (
            props.messages.map((message, index) => {
              const previous = props.messages[index - 1]
              const next = props.messages[index + 1]

              const { outgoing } = isOutgoingMessage({
                message,
                accountEmail: props.accountEmail,
              })
              const previousOutgoing = previous
                ? isOutgoingMessage({
                    message: previous,
                    accountEmail: props.accountEmail,
                  }).outgoing
                : null
              const nextOutgoing = next
                ? isOutgoingMessage({
                    message: next,
                    accountEmail: props.accountEmail,
                  }).outgoing
                : null

              const { show: showDivider } = shouldShowTimeDivider({
                previousDate: previous?.date,
                currentDate: message.date,
              })
              const nextShowsDivider = next
                ? shouldShowTimeDivider({
                    previousDate: message.date,
                    currentDate: next.date,
                  }).show
                : true

              const senderEmail = extractEmailAddress({ raw: message.from }).email
              const prevSenderEmail = previous
                ? extractEmailAddress({ raw: previous.from }).email
                : ''
              const nextSenderEmail = next
                ? extractEmailAddress({ raw: next.from }).email
                : ''

              const sameGroupAsPrevious =
                !showDivider &&
                previousOutgoing === outgoing &&
                senderEmail === prevSenderEmail
              const sameGroupAsNext =
                !nextShowsDivider &&
                nextOutgoing === outgoing &&
                senderEmail === nextSenderEmail

              const { name: senderName } = formatSenderName({ from: message.from })
              const senderHasPhoto = Boolean(
                senderEmail && props.contactPhotoEmails?.has(senderEmail),
              )
              const { label: dividerLabel } = formatMessageTimestamp({
                date: message.date,
              })
              const { label: shortDate } = formatEmailDate({ date: message.date })

              const rawBody = message.body || message.snippet || '(empty message)'
              const hasHtml = Boolean(message.html || message.rawMime)
              // HTML mail reads as a full-width card with its sender above it, sent or received.
              const fullWidthHtml = hasHtml
              const bubbleOutgoing = outgoing && !fullWidthHtml
              const { mainText, quotedText } = splitQuotedBody({ body: rawBody })
              const quoteOpen = expandedQuotes.has(message.id)
              // A reply's HTML carries the whole thread below it; show only the
              // new part until the person opens the quoted text.
              const htmlSplit = message.html
                ? splitQuotedHtml({ html: message.html })
                : { mainHtml: '', hasQuote: false }
              const hasQuote = hasHtml ? htmlSplit.hasQuote : Boolean(quotedText)
              const detailsOpen = expandedDetails.has(message.id)

              return (
                <div
                  key={message.id}
                  className={cn(
                    'flex flex-col',
                    !sameGroupAsPrevious && index > 0 && 'mt-2.5',
                  )}
                >
                  {showDivider && dividerLabel && (
                    <div className='my-3 flex items-center justify-center'>
                      <span className='rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground'>
                        {dividerLabel}
                      </span>
                    </div>
                  )}

                  {fullWidthHtml ? (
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
                        onClick={() => toggleDetails(message.id)}
                        aria-expanded={detailsOpen}
                        title='Show message details'
                        className='shrink-0 text-[10px] tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground'
                      >
                        {shortDate}
                      </button>
                    </div>
                  ) : (
                    !outgoing &&
                    !sameGroupAsPrevious && (
                      <span className='mb-1 ml-10 text-[11px] font-medium text-muted-foreground'>
                        {senderName}
                      </span>
                    )
                  )}

                  <div
                    className={cn(
                      'group flex items-end gap-2',
                      outgoing ? 'justify-end' : 'justify-start',
                    )}
                  >
                    {/* Incoming sender avatar aligned to the bottom bubble of a group */}
                    {!outgoing && !fullWidthHtml && (
                      <div className='flex size-7 shrink-0 items-center justify-center'>
                        {!sameGroupAsNext ? (
                          <EmailContactAvatar
                            accountId={props.accountId}
                            name={senderName}
                            email={senderEmail}
                            hasPhoto={senderHasPhoto}
                            size='sm'
                          />
                        ) : null}
                      </div>
                    )}

                    <article
                      data-direction={outgoing ? 'outgoing' : 'incoming'}
                      className={cn(
                        'flex min-w-0 flex-col gap-2 text-sm leading-relaxed text-pretty',
                        fullWidthHtml
                          ? 'w-full rounded-xl bg-secondary p-1.5 text-secondary-foreground'
                          : cn(
                              'max-w-[78%] rounded-[18px] px-3.5 py-2',
                              outgoing
                                ? cn(
                                    'bg-info text-info-foreground',
                                    !sameGroupAsNext && 'rounded-br-[4px]',
                                  )
                                : cn(
                                    'bg-secondary text-secondary-foreground',
                                    !sameGroupAsNext && 'rounded-bl-[4px]',
                                  ),
                            ),
                      )}
                    >
                      <EmailMessageBody
                        html={
                          htmlSplit.hasQuote && !quoteOpen
                            ? htmlSplit.mainHtml
                            : message.html
                        }
                        rawMime={message.rawMime}
                        text={mainText}
                        fallback='(empty message)'
                        light={fullWidthHtml}
                        title={`Email from ${senderName}`}
                      />

                      {hasQuote && (
                        <div className='flex flex-col gap-1.5'>
                          <button
                            type='button'
                            onClick={() => toggleQuote(message.id)}
                            className={cn(
                              'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-100',
                              bubbleOutgoing
                                ? 'bg-info-foreground/15 text-info-foreground/90'
                                : 'bg-background/60 text-muted-foreground',
                            )}
                          >
                            {quoteOpen ? (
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
                          {quoteOpen && !hasHtml && (
                            <div
                              className={cn(
                                'whitespace-pre-wrap break-words border-l-2 pl-2.5 text-xs leading-relaxed opacity-85',
                                bubbleOutgoing
                                  ? 'border-info-foreground/40'
                                  : 'border-border',
                              )}
                            >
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
                          outgoing={bubbleOutgoing}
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

                    {/* Subtle hover timestamp / details toggle */}
                    {!fullWidthHtml && (
                      <button
                        type='button'
                        onClick={() => toggleDetails(message.id)}
                        aria-expanded={detailsOpen}
                        title='Show message details'
                        className={cn(
                          'shrink-0 self-center text-[10px] tabular-nums text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100',
                          outgoing && 'order-first',
                        )}
                      >
                        {shortDate}
                      </button>
                    )}
                  </div>

                  {detailsOpen && (
                    <p
                      className={cn(
                        'mt-1 text-[11px] text-muted-foreground',
                        bubbleOutgoing
                          ? 'pr-1 text-right'
                          : fullWidthHtml
                            ? 'pl-1 text-left'
                            : 'pl-10 text-left',
                      )}
                    >
                      From: {message.from} · To: {message.to || 'me'}
                      {message.cc ? ` · Cc: ${message.cc}` : ''}
                    </p>
                  )}
                </div>
              )
            })
          )}
        </div>,
        streamRef,
      )}
    </div>
  )
}
