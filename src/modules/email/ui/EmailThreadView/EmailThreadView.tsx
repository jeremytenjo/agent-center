import { useEffect, useId, useRef, useState } from 'react'
import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  Loader2Icon,
  MailIcon,
  MailOpenIcon,
  PaperclipIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from '../../../../lib/utils'
import type { EmailMessage, EmailThreadSummary } from '../../../../schemas/email.schema'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import { EmailMessageBody } from '../EmailMessageBody/EmailMessageBody'
import { formatEmailDate, formatSenderName } from '../utils/emailApi/emailApi'
import {
  extractEmailAddress,
  formatMessageTimestamp,
  isOutgoingMessage,
  shouldShowTimeDivider,
  splitQuotedBody,
} from '../utils/messageFormatting/messageFormatting'

const formatSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : bytes >= 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${bytes} B`

/**
 * Text-message style conversation view for a selected email thread, with
 * left/right chat bubbles, grouped timestamps, collapsible quoted replies,
 * and an always-ready bottom message composer.
 */
export function EmailThreadView(props: {
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  thread: EmailThreadSummary
  messages: EmailMessage[]
  accountEmail?: string
  loading: boolean
  error: string | null
  replyFocusTrigger: number
  onBack?: () => void
  onArchive: () => void
  onTrash: () => void
  onToggleUnread: () => void
  onToggleStar: () => void
  onReply: (body: string) => Promise<void>
}) {
  const [replyBody, setReplyBody] = useState('')
  const [sending, setSending] = useState(false)
  const [replyError, setReplyError] = useState<string | null>(null)
  const [expandedQuotes, setExpandedQuotes] = useState<Set<string>>(new Set())
  const [expandedDetails, setExpandedDetails] = useState<Set<string>>(new Set())
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const formRef = useRef<HTMLFormElement | null>(null)
  const streamRef = useRef<HTMLDivElement | null>(null)
  const replyId = useId()

  useEffect(() => {
    setReplyBody('')
    setReplyError(null)
    setExpandedQuotes(new Set())
    setExpandedDetails(new Set())
  }, [props.thread.id])

  useEffect(() => {
    if (props.replyFocusTrigger > 0) {
      requestAnimationFrame(() => textareaRef.current?.focus())
    }
  }, [props.replyFocusTrigger])

  useEffect(() => {
    const stream = streamRef.current
    if (stream) stream.scrollTop = stream.scrollHeight
  }, [props.thread.id, props.messages.length])

  const sendReply = async (): Promise<void> => {
    const trimmed = replyBody.trim()
    if (!trimmed || sending) return
    setSending(true)
    setReplyError(null)
    try {
      await props.onReply(trimmed)
      setReplyBody('')
    } catch (reason) {
      setReplyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSending(false)
    }
  }

  const toggleQuote = (messageId: string): void => {
    setExpandedQuotes((previous) => {
      const next = new Set(previous)
      if (next.has(messageId)) next.delete(messageId)
      else next.add(messageId)
      return next
    })
  }

  const toggleDetails = (messageId: string): void => {
    setExpandedDetails((previous) => {
      const next = new Set(previous)
      if (next.has(messageId)) next.delete(messageId)
      else next.add(messageId)
      return next
    })
  }

  // Pick the primary conversation partner for the header (latest incoming sender, fallback to thread.from).
  const latestIncoming = [...props.messages]
    .reverse()
    .find(
      (message) =>
        !isOutgoingMessage({ message, accountEmail: props.accountEmail }).outgoing,
    )
  const headerSenderRaw = latestIncoming?.from ?? props.thread.from
  const { name: headerName } = formatSenderName({ from: headerSenderRaw })
  const { email: headerEmail } = extractEmailAddress({ raw: headerSenderRaw })
  const headerHasPhoto = Boolean(
    headerEmail && props.contactPhotoEmails?.has(headerEmail),
  )

  const canSend = Boolean(replyBody.trim()) && !sending

  return (
    <div className='flex h-full min-h-0 flex-col bg-background'>
      {/* Conversation header */}
      <div className='flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-2.5'>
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
            name={headerName}
            email={headerEmail}
            hasPhoto={headerHasPhoto}
            size='md'
          />
          <div className='min-w-0'>
            <div className='flex items-center gap-2'>
              <h2 className='truncate text-sm font-semibold text-foreground'>
                {headerName}
              </h2>
              {props.messages.length > 1 && (
                <Badge variant='secondary' className='h-4 px-1.5 text-[10px] font-normal'>
                  {props.messages.length}
                </Badge>
              )}
            </div>
            <p className='truncate text-xs text-muted-foreground'>
              {props.thread.subject || '(No subject)'}
            </p>
          </div>
        </div>

        <div className='flex shrink-0 items-center gap-1'>
          <Button
            size='icon-sm'
            variant='ghost'
            onClick={props.onToggleStar}
            aria-label={props.thread.starred ? 'Unstar thread' : 'Star thread'}
            title={props.thread.starred ? 'Unstar (s)' : 'Star (s)'}
          >
            <StarIcon
              className={cn(
                'size-4',
                props.thread.starred && 'fill-warning text-warning',
              )}
            />
          </Button>
          <Button
            size='icon-sm'
            variant='ghost'
            onClick={props.onToggleUnread}
            aria-label={props.thread.unread ? 'Mark as read' : 'Mark as unread'}
            title={props.thread.unread ? 'Mark as read (u)' : 'Mark as unread (u)'}
          >
            {props.thread.unread ? (
              <MailOpenIcon className='size-4' />
            ) : (
              <MailIcon className='size-4' />
            )}
          </Button>
          <Button
            size='icon-sm'
            variant='ghost'
            onClick={props.onArchive}
            aria-label='Archive'
            title='Archive (e)'
          >
            <ArchiveIcon className='size-4' />
          </Button>
          <Button
            size='icon-sm'
            variant='ghost'
            onClick={props.onTrash}
            aria-label='Delete'
            title='Delete (#)'
            className='hover:text-destructive'
          >
            <Trash2Icon className='size-4' />
          </Button>
        </div>
      </div>

      {/* Chat message stream */}
      <div
        ref={streamRef}
        className='min-h-0 flex-1 overflow-y-auto px-2.5 py-3 @[540px]:px-5'
      >
        <div className='flex w-full flex-col gap-1'>
          {props.error ? (
            <p role='alert' className='py-6 text-center text-sm text-destructive'>
              {props.error}
            </p>
          ) : props.loading && props.messages.length === 0 ? (
            <div className='flex flex-col gap-3 py-2'>
              <Skeleton className='h-14 w-3/5 rounded-[18px]' />
              <Skeleton className='ml-auto h-12 w-2/5 rounded-[18px]' />
              <Skeleton className='h-16 w-2/3 rounded-[18px]' />
            </div>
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
              const fullWidthHtml = hasHtml && !outgoing
              const { mainText, quotedText } = splitQuotedBody({ body: rawBody })
              const quoteOpen = expandedQuotes.has(message.id)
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
                        html={message.html}
                        rawMime={message.rawMime}
                        text={mainText}
                        fallback='(empty message)'
                        title={`Email from ${senderName}`}
                      />

                      {!hasHtml && quotedText && (
                        <div className='flex flex-col gap-1.5'>
                          <button
                            type='button'
                            onClick={() => toggleQuote(message.id)}
                            className={cn(
                              'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-100',
                              outgoing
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
                          {quoteOpen && (
                            <div
                              className={cn(
                                'whitespace-pre-wrap break-words border-l-2 pl-2.5 text-xs leading-relaxed opacity-85',
                                outgoing ? 'border-info-foreground/40' : 'border-border',
                              )}
                            >
                              {quotedText}
                            </div>
                          )}
                        </div>
                      )}

                      {message.attachments.length > 0 && (
                        <div className='flex flex-wrap gap-1.5 pt-0.5'>
                          {message.attachments.map((file, fileIndex) => (
                            <span
                              key={`${file.filename}-${fileIndex}`}
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs',
                                outgoing
                                  ? 'bg-info-foreground/15 text-info-foreground'
                                  : 'bg-background/70 text-foreground',
                              )}
                            >
                              <PaperclipIcon className='size-3 shrink-0' />
                              <span className='max-w-44 truncate'>{file.filename}</span>
                              {file.size > 0 && (
                                <span className='opacity-75'>
                                  ({formatSize(file.size)})
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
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
                        outgoing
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
        </div>
      </div>

      {/* Pinned text-message composer */}
      <div className='shrink-0 border-t border-border bg-background px-4 py-3 @[540px]:px-6'>
        <form
          ref={formRef}
          className='mx-auto flex max-w-2xl flex-col gap-1.5'
          onSubmit={(event) => {
            event.preventDefault()
            void sendReply()
          }}
        >
          {replyError && (
            <p role='alert' className='px-2 text-xs text-destructive'>
              {replyError}
            </p>
          )}
          <div className='flex items-end gap-2 rounded-[22px] border border-border bg-card py-1.5 pr-1.5 pl-4 transition-shadow focus-within:border-ring/40 focus-within:ring-2 focus-within:ring-ring/20'>
            <label htmlFor={replyId} className='sr-only'>
              Reply message
            </label>
            <textarea
              ref={textareaRef}
              id={replyId}
              rows={1}
              value={replyBody}
              onChange={(event) => setReplyBody(event.target.value)}
              placeholder={`Message ${headerName}…`}
              disabled={sending}
              className='h-auto max-h-36 min-h-8 w-full flex-1 resize-none bg-transparent py-1.5 text-sm leading-5 text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50'
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                if (event.shiftKey && !event.metaKey && !event.ctrlKey) return
                event.preventDefault()
                if (event.nativeEvent.isComposing || event.keyCode === 229) return
                formRef.current?.requestSubmit()
              }}
            />
            <button
              type='submit'
              aria-label={sending ? 'Sending reply' : 'Send reply'}
              title='Send (Enter)'
              disabled={!canSend}
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full transition-colors',
                canSend
                  ? 'bg-info text-info-foreground hover:opacity-90'
                  : 'bg-muted text-muted-foreground opacity-50',
              )}
            >
              {sending ? (
                <Loader2Icon className='size-4 motion-safe:animate-spin' />
              ) : (
                <ArrowUpIcon className='size-4' />
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
