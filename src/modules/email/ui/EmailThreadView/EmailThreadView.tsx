import { useEffect, useRef, useState } from 'react'
import {
  ArchiveIcon,
  Loader2Icon,
  MailIcon,
  MailOpenIcon,
  PaperclipIcon,
  ReplyIcon,
  SendIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Textarea } from '../../../../components/ui/textarea'
import { cn } from '../../../../lib/utils'
import type { EmailMessage, EmailThreadSummary } from '../../../../schemas/email.schema'
import { formatEmailDate, formatSenderName } from '../utils/emailApi/emailApi'

const formatSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : bytes >= 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${bytes} B`

/**
 * Reusable reading pane for a selected email thread with Archive, Delete,
 * Read/Unread, Star, and inline Reply composer.
 */
export function EmailThreadView(props: {
  thread: EmailThreadSummary
  messages: EmailMessage[]
  loading: boolean
  error: string | null
  replyFocusTrigger: number
  onArchive: () => void
  onTrash: () => void
  onToggleUnread: () => void
  onToggleStar: () => void
  onReply: (body: string) => Promise<void>
}) {
  const [replyOpen, setReplyOpen] = useState(false)
  const [replyBody, setReplyBody] = useState('')
  const [sending, setSending] = useState(false)
  const [replyError, setReplyError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    setReplyOpen(false)
    setReplyBody('')
    setReplyError(null)
    setExpanded(new Set())
  }, [props.thread.id])

  useEffect(() => {
    if (props.replyFocusTrigger > 0) {
      setReplyOpen(true)
      requestAnimationFrame(() => textareaRef.current?.focus())
    }
  }, [props.replyFocusTrigger])

  const sendReply = async (): Promise<void> => {
    const trimmed = replyBody.trim()
    if (!trimmed || sending) return
    setSending(true)
    setReplyError(null)
    try {
      await props.onReply(trimmed)
      setReplyBody('')
      setReplyOpen(false)
    } catch (reason) {
      setReplyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSending(false)
    }
  }

  const latest = props.messages[props.messages.length - 1]

  return (
    <div className='flex h-full min-h-0 flex-col bg-background'>
      {/* Sticky action toolbar */}
      <div className='flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2'>
        <div className='flex items-center gap-1'>
          <Button
            size='sm'
            variant='outline'
            onClick={props.onArchive}
            title='Archive (e)'
          >
            <ArchiveIcon data-icon='inline-start' />
            Archive
          </Button>
          <Button
            size='sm'
            variant='outline'
            onClick={props.onTrash}
            title='Delete (#)'
            className='hover:text-destructive'
          >
            <Trash2Icon data-icon='inline-start' />
            Delete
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
            onClick={props.onToggleStar}
            aria-label={props.thread.starred ? 'Unstar thread' : 'Star thread'}
            title={props.thread.starred ? 'Unstar (s)' : 'Star (s)'}
          >
            <StarIcon
              className={cn(
                'size-4',
                props.thread.starred && 'fill-amber-400 text-amber-400',
              )}
            />
          </Button>
        </div>
        <Button
          size='sm'
          onClick={() => {
            setReplyOpen(true)
            requestAnimationFrame(() => textareaRef.current?.focus())
          }}
          title='Reply (r)'
        >
          <ReplyIcon data-icon='inline-start' />
          Reply
        </Button>
      </div>

      {/* Messages */}
      <div className='min-h-0 flex-1 overflow-y-auto px-6 py-5'>
        <div className='mx-auto flex max-w-3xl flex-col gap-4'>
          <div className='flex flex-wrap items-baseline gap-2'>
            <h2 className='text-xl font-semibold text-balance'>
              {props.thread.subject}
            </h2>
            {props.messages.length > 1 && (
              <Badge variant='secondary'>{props.messages.length} messages</Badge>
            )}
          </div>

          {props.error ? (
            <p role='alert' className='text-sm text-destructive'>
              {props.error}
            </p>
          ) : props.loading && props.messages.length === 0 ? (
            <div className='flex flex-col gap-3'>
              <Skeleton className='h-32 w-full rounded-lg' />
              <Skeleton className='h-24 w-full rounded-lg' />
            </div>
          ) : (
            <div className='flex flex-col gap-3'>
              {props.messages.map((message, index) => {
                const isLatest = index === props.messages.length - 1
                const isOpen =
                  isLatest || props.messages.length <= 2 || expanded.has(message.id)
                const { name: sender } = formatSenderName({ from: message.from })
                const { label: date } = formatEmailDate({ date: message.date })
                return (
                  <article
                    key={message.id}
                    className='rounded-lg border border-border bg-card'
                  >
                    <button
                      type='button'
                      onClick={() => {
                        if (isLatest) return
                        setExpanded((previous) => {
                          const next = new Set(previous)
                          if (next.has(message.id)) next.delete(message.id)
                          else next.add(message.id)
                          return next
                        })
                      }}
                      className='flex w-full items-start justify-between gap-3 px-4 py-3 text-left'
                    >
                      <div className='min-w-0'>
                        <p className='truncate text-sm font-medium'>{sender}</p>
                        <p className='truncate text-xs text-muted-foreground'>
                          {isOpen
                            ? `To: ${message.to || 'me'}${message.cc ? ` · Cc: ${message.cc}` : ''}`
                            : message.snippet}
                        </p>
                      </div>
                      <span className='shrink-0 text-xs tabular-nums text-muted-foreground'>
                        {date}
                      </span>
                    </button>
                    {isOpen && (
                      <div className='flex flex-col gap-3 border-t border-border/60 px-4 py-3'>
                        <div className='whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/95'>
                          {message.body || message.snippet || '(empty message)'}
                        </div>
                        {message.attachments.length > 0 && (
                          <div className='flex flex-wrap gap-1.5 pt-1'>
                            {message.attachments.map((file, fileIndex) => (
                              <Badge
                                key={`${file.filename}-${fileIndex}`}
                                variant='outline'
                                className='gap-1 text-xs font-normal'
                              >
                                <PaperclipIcon className='size-3' />
                                <span>{file.filename}</span>
                                {file.size > 0 && (
                                  <span className='text-muted-foreground'>
                                    ({formatSize(file.size)})
                                  </span>
                                )}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}

          {/* Inline Reply Composer */}
          {replyOpen ? (
            <form
              className='flex flex-col gap-2 rounded-lg border border-border bg-card p-3'
              onSubmit={(event) => {
                event.preventDefault()
                void sendReply()
              }}
            >
              <div className='flex items-center justify-between text-xs text-muted-foreground'>
                <span>
                  Replying to{' '}
                  <strong className='font-medium text-foreground'>
                    {latest ? formatSenderName({ from: latest.from }).name : 'sender'}
                  </strong>
                </span>
                <span>⌘↵ to send</span>
              </div>
              <Textarea
                ref={textareaRef}
                value={replyBody}
                onChange={(event) => setReplyBody(event.target.value)}
                placeholder='Write your reply…'
                aria-label='Reply message'
                rows={5}
                disabled={sending}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                    event.preventDefault()
                    void sendReply()
                  }
                }}
              />
              {replyError && (
                <p role='alert' className='text-xs text-destructive'>
                  {replyError}
                </p>
              )}
              <div className='flex items-center justify-end gap-2'>
                <Button
                  type='button'
                  size='sm'
                  variant='ghost'
                  onClick={() => setReplyOpen(false)}
                  disabled={sending}
                >
                  Cancel
                </Button>
                <Button type='submit' size='sm' disabled={sending || !replyBody.trim()}>
                  {sending ? (
                    <Loader2Icon className='size-3.5 animate-spin' />
                  ) : (
                    <SendIcon data-icon='inline-start' />
                  )}
                  Send reply
                </Button>
              </div>
            </form>
          ) : (
            <div className='pt-1'>
              <Button
                size='sm'
                variant='outline'
                onClick={() => {
                  setReplyOpen(true)
                  requestAnimationFrame(() => textareaRef.current?.focus())
                }}
              >
                <ReplyIcon data-icon='inline-start' />
                Reply
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
