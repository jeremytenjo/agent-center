import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from 'cn'
import type { EmailMessage } from '../../../../schemas/email.schema'
import { useEmailShell } from '../emailData/emailData'
import { StreamMessage } from './StreamMessage/StreamMessage'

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
  // Whether the reader is at the latest message; the stream keeps them there.
  const pinnedRef = useRef(true)
  const lastInputRef = useRef(-Infinity)
  const markInput = (): void => {
    lastInputRef.current = performance.now()
    pinnedRef.current = false
  }

  useEffect(() => {
    pinnedRef.current = true
    const stream = streamRef.current
    if (stream) stream.scrollTop = stream.scrollHeight
  }, [props.threadId, props.messages.length])

  useEffect(() => {
    const stream = streamRef.current
    stream?.addEventListener('email-reader-input', markInput)
    return () => stream?.removeEventListener('email-reader-input', markInput)
  }, [])

  // Message bodies render in iframes that grow as they load, and the phone's
  // floating bars pad the stream once measured: follow both to the bottom.
  useEffect(() => {
    const stream = streamRef.current
    const content = contentRef.current
    if (!stream || !content || typeof ResizeObserver === 'undefined') return undefined
    const follow = (): void => {
      if (pinnedRef.current) stream.scrollTop = stream.scrollHeight
    }
    const observer = new ResizeObserver(follow)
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
      onScroll={(event) => {
        const stream = event.currentTarget
        const atBottom = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 48
        // A body that shrinks scrolls the stream too; only the reader leaves the bottom.
        if (atBottom) pinnedRef.current = true
        else if (performance.now() - lastInputRef.current < 1000)
          pinnedRef.current = false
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
            <div className='py-4'>
              <ErrorMessage message={props.error} />
            </div>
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
            props.messages.map((message, index) => (
              <StreamMessage
                key={message.id}
                accountId={props.accountId}
                threadId={props.threadId}
                message={message}
                previous={props.messages[index - 1]}
                first={index === 0}
                accountEmail={props.accountEmail}
                contactPhotoEmails={props.contactPhotoEmails}
                quoteOpen={expandedQuotes.has(message.id)}
                detailsOpen={expandedDetails.has(message.id)}
                onToggleQuote={() => toggleQuote(message.id)}
                onToggleDetails={() => toggleDetails(message.id)}
                onOpenAttachment={props.onOpenAttachment}
              />
            ))
          )}
        </div>,
        streamRef,
      )}
    </div>
  )
}
