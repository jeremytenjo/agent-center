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
 * A thread's messages in every shell: each one a card under its sender's photo,
 * name and time, with time dividers, collapsible quoted replies, per-message
 * details and attachments. It scrolls itself to the latest message.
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

  const contentRef = useRef<HTMLDivElement | null>(null)
  // Whether the stream keeps the latest message in view: its start at the top,
  // or the end of the thread when it is shorter than the screen.
  const anchoredRef = useRef(true)
  const lastInputRef = useRef(-Infinity)
  const markInput = (): void => {
    lastInputRef.current = performance.now()
  }
  const showLatest = (): void => {
    const stream = streamRef.current
    const latest = contentRef.current?.querySelector<HTMLElement>('[data-latest-message]')
    if (!stream) return
    if (!latest) {
      stream.scrollTop = stream.scrollHeight
      return
    }
    const top =
      latest.getBoundingClientRect().top -
      stream.getBoundingClientRect().top +
      stream.scrollTop -
      parseFloat(getComputedStyle(stream).paddingTop)
    // The browser stops at the end when the message is shorter than the screen.
    stream.scrollTop = top
  }

  useEffect(() => {
    anchoredRef.current = true
    showLatest()
  }, [props.threadId, props.messages.length])

  // Message bodies render in iframes that grow as they load, and the phone's
  // floating bars pad the stream once measured: keep the latest message placed.
  useEffect(() => {
    const stream = streamRef.current
    const content = contentRef.current
    if (!stream || !content || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => {
      if (anchoredRef.current) showLatest()
    })
    observer.observe(stream)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])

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
      onWheel={markInput}
      onTouchMove={markInput}
      onKeyDown={markInput}
      // Bodies that resize scroll the stream too; only the reader's own scroll
      // lets go of the latest message.
      onScroll={() => {
        if (performance.now() - lastInputRef.current < 1000) anchoredRef.current = false
      }}
      className={cn(
        'min-h-0 flex-1 overflow-y-auto overscroll-y-contain',
        touch ? 'px-3 py-3' : 'px-2.5 py-3 @[540px]:px-5',
        props.className,
      )}
    >
      {(props.wrap ?? ((content: ReactNode) => content))(
        <div ref={contentRef} className='flex w-full flex-col gap-1'>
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
              <Skeleton className='h-20 w-full rounded-xl' />
              <Skeleton className='h-14 w-full rounded-xl' />
              <Skeleton className='h-24 w-full rounded-xl' />
            </div>
          ) : !props.loading && props.messages.length === 0 ? (
            <p className='p-8 text-center text-sm text-muted-foreground'>
              No messages in this conversation.
            </p>
          ) : (
            props.messages.map((message, index) => {
              const previous = props.messages[index - 1]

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
              const hasHtml = Boolean(message.html || message.rawMime)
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
                  data-latest-message={
                    index === props.messages.length - 1 ? '' : undefined
                  }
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
                      onClick={() => toggleDetails(message.id)}
                      aria-expanded={detailsOpen}
                      title='Show message details'
                      className='shrink-0 text-[10px] tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground'
                    >
                      {shortDate}
                    </button>
                  </div>

                  <article
                    data-direction={outgoing ? 'outgoing' : 'incoming'}
                    className='flex w-full min-w-0 flex-col gap-2 rounded-xl bg-secondary p-1.5 text-sm leading-relaxed text-pretty text-secondary-foreground'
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
                      light
                      title={`Email from ${senderName}`}
                    />

                    {hasQuote && (
                      <div className='flex flex-col gap-1.5'>
                        <button
                          type='button'
                          onClick={() => toggleQuote(message.id)}
                          className='inline-flex w-fit items-center gap-1 rounded-full bg-background/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-opacity hover:opacity-100'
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

                  {detailsOpen && (
                    <p className='mt-1 pl-1 text-left text-[11px] text-muted-foreground'>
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
