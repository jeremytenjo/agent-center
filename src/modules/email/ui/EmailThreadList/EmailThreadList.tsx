import { useEffect, useRef } from 'react'
import {
  ArchiveIcon,
  InboxIcon,
  Loader2Icon,
  MailIcon,
  MailOpenIcon,
  MessageSquareIcon,
  PenSquareIcon,
  SearchIcon,
  SendIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { Input } from '../../../../components/ui/input'
import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from '../../../../lib/utils'
import type { EmailFolder, EmailThreadSummary } from '../../../../schemas/email.schema'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import { formatEmailDate, formatSenderName } from '../utils/emailApi/emailApi'
import { extractEmailAddress } from '../utils/messageFormatting/messageFormatting'

const FOLDERS: { id: EmailFolder; label: string; Icon: typeof InboxIcon }[] = [
  { id: 'inbox', label: 'Inbox', Icon: InboxIcon },
  { id: 'unread', label: 'Unread', Icon: MailIcon },
  { id: 'starred', label: 'Starred', Icon: StarIcon },
  { id: 'sent', label: 'Sent', Icon: SendIcon },
  { id: 'all', label: 'All', Icon: MailOpenIcon },
]

/**
 * Text-message style conversation list with contact avatars, unread dots,
 * folder filters, search, hover quick actions, and pagination.
 */
export function EmailThreadList(props: {
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  folder: EmailFolder
  onFolderChange: (folder: EmailFolder) => void
  searchInput: string
  onSearchInputChange: (value: string) => void
  onSearchSubmit: () => void
  threads: EmailThreadSummary[]
  selectedThreadId: string | null
  loading: boolean
  error: string | null
  hasMore: boolean
  onLoadMore: () => void
  onCompose: () => void
  onSelectThread: (thread: EmailThreadSummary) => void
  onArchive: (thread: EmailThreadSummary) => void
  onTrash: (thread: EmailThreadSummary) => void
  onToggleUnread: (thread: EmailThreadSummary) => void
  onToggleStar: (thread: EmailThreadSummary) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const loadMoreRef = useRef<HTMLDivElement>(null)
  const { hasMore, loading, onLoadMore } = props
  const threadCount = props.threads.length

  useEffect(() => {
    const sentinel = loadMoreRef.current
    if (!sentinel || !hasMore || loading) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMore()
      },
      { root: scrollRef.current, rootMargin: '240px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, loading, onLoadMore, threadCount])

  return (
    <div className='flex h-full min-h-0 flex-col border-r border-border bg-background'>
      <div className='flex flex-col gap-2 border-b border-border p-3'>
        <div className='flex items-center gap-1.5'>
          <form
            className='relative min-w-0 flex-1'
            onSubmit={(event) => {
              event.preventDefault()
              props.onSearchSubmit()
            }}
          >
            <SearchIcon
              aria-hidden='true'
              className='pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground'
            />
            <Input
              type='search'
              value={props.searchInput}
              onChange={(event) => props.onSearchInputChange(event.target.value)}
              placeholder='Search messages…'
              aria-label='Search mail'
              className='h-8 rounded-full pl-8 text-xs'
            />
          </form>
          <Button
            size='icon-sm'
            variant='ghost'
            onClick={props.onCompose}
            aria-label='Compose email'
            title='New message (c)'
          >
            <PenSquareIcon className='size-4' />
          </Button>
        </div>

        <div
          role='group'
          aria-label='Email folders'
          className='flex items-center gap-1 overflow-x-auto'
        >
          {FOLDERS.map(({ id, label, Icon }) => {
            const active = props.folder === id
            return (
              <button
                key={id}
                type='button'
                aria-pressed={active}
                onClick={() => props.onFolderChange(id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs transition-colors',
                  active
                    ? 'bg-accent font-medium text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                )}
              >
                <Icon aria-hidden='true' className='size-3' />
                {label}
              </button>
            )
          })}
        </div>
      </div>

      <div ref={scrollRef} className='min-h-0 flex-1 overflow-y-auto py-1.5'>
        {props.error ? (
          <div role='alert' className='p-4 text-xs text-destructive'>
            {props.error}
          </div>
        ) : props.loading && props.threads.length === 0 ? (
          <ul
            role='status'
            aria-label='Loading conversations'
            className='flex flex-col gap-0.5 px-2'
          >
            {Array.from({ length: 6 }, (_, index) => (
              <li
                key={index}
                className='flex items-center gap-2.5 rounded-xl px-2.5 py-2.5'
              >
                <div className='flex shrink-0 items-center gap-1.5'>
                  <span
                    aria-hidden='true'
                    className='size-2 shrink-0 rounded-full bg-transparent'
                  />
                  <Skeleton className='size-10 shrink-0 rounded-full' />
                </div>
                <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                  <div className='flex items-center justify-between gap-2'>
                    <Skeleton className='h-3.5 w-2/5 rounded' />
                    <Skeleton className='h-3 w-10 shrink-0 rounded' />
                  </div>
                  <Skeleton className='h-3 w-3/4 rounded' />
                  <Skeleton className='h-3 w-11/12 rounded' />
                </div>
              </li>
            ))}
          </ul>
        ) : props.threads.length === 0 ? (
          <div className='flex flex-col items-center justify-center gap-2 px-6 py-12 text-center'>
            <MessageSquareIcon className='size-6 text-muted-foreground/60' />
            <p className='text-sm font-medium'>All caught up</p>
            <p className='text-xs text-muted-foreground'>
              No conversations match this folder or search.
            </p>
          </div>
        ) : (
          <ul className='flex flex-col gap-0.5 px-2'>
            {props.threads.map((thread) => {
              const selected = thread.id === props.selectedThreadId
              const { name: sender } = formatSenderName({ from: thread.from })
              const { email: senderEmail } = extractEmailAddress({ raw: thread.from })
              const hasPhoto = Boolean(
                senderEmail && props.contactPhotoEmails?.has(senderEmail),
              )
              const { label: date } = formatEmailDate({ date: thread.date })
              return (
                <li key={thread.id} className='group relative'>
                  <div
                    role='button'
                    tabIndex={0}
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => props.onSelectThread(thread)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        props.onSelectThread(thread)
                      }
                    }}
                    className={cn(
                      'flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:bg-accent/60',
                      selected && 'bg-accent',
                    )}
                  >
                    {/* Unread indicator dot + circular contact avatar */}
                    <div className='flex shrink-0 items-center gap-1.5'>
                      <span
                        aria-hidden='true'
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          thread.unread ? 'bg-info' : 'bg-transparent',
                        )}
                      />
                      <EmailContactAvatar
                        accountId={props.accountId}
                        name={sender}
                        email={senderEmail}
                        hasPhoto={hasPhoto}
                        size='lg'
                        selected={selected}
                      />
                    </div>

                    {/* Contact name, timestamp, subject, and message preview */}
                    <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
                      <div className='flex items-center justify-between gap-2'>
                        <div className='flex min-w-0 items-center gap-1.5'>
                          <span
                            className={cn(
                              'truncate text-sm',
                              thread.unread
                                ? 'font-semibold text-foreground'
                                : 'font-medium text-foreground/90',
                            )}
                          >
                            {sender}
                          </span>
                          {thread.starred && (
                            <StarIcon
                              aria-hidden='true'
                              className='size-3 shrink-0 fill-warning text-warning'
                            />
                          )}
                          {thread.messageCount > 1 && (
                            <span className='shrink-0 rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground'>
                              {thread.messageCount}
                            </span>
                          )}
                        </div>
                        <span className='shrink-0 text-[11px] tabular-nums text-muted-foreground group-hover:opacity-0'>
                          {date}
                        </span>
                      </div>
                      <p
                        className={cn(
                          'truncate text-xs',
                          thread.unread
                            ? 'font-medium text-foreground'
                            : 'text-foreground/80',
                        )}
                      >
                        {thread.subject}
                      </p>
                      <p className='truncate text-xs text-muted-foreground'>
                        {thread.snippet}
                      </p>
                    </div>
                  </div>

                  {/* Hover quick actions */}
                  <div className='pointer-events-none absolute top-2 right-2 flex items-center gap-0.5 rounded-full border border-border bg-background/95 p-0.5 opacity-0 shadow-sm transition-opacity group-hover:pointer-events-auto group-hover:opacity-100'>
                    <button
                      type='button'
                      aria-label={thread.starred ? 'Unstar thread' : 'Star thread'}
                      title={thread.starred ? 'Unstar (s)' : 'Star (s)'}
                      onClick={(event) => {
                        event.stopPropagation()
                        props.onToggleStar(thread)
                      }}
                      className='flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground'
                    >
                      <StarIcon
                        className={cn(
                          'size-3.5',
                          thread.starred && 'fill-warning text-warning',
                        )}
                      />
                    </button>
                    <button
                      type='button'
                      aria-label='Archive thread'
                      title='Archive (e)'
                      onClick={(event) => {
                        event.stopPropagation()
                        props.onArchive(thread)
                      }}
                      className='flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground'
                    >
                      <ArchiveIcon className='size-3.5' />
                    </button>
                    <button
                      type='button'
                      aria-label={thread.unread ? 'Mark as read' : 'Mark as unread'}
                      title={thread.unread ? 'Mark as read (u)' : 'Mark as unread (u)'}
                      onClick={(event) => {
                        event.stopPropagation()
                        props.onToggleUnread(thread)
                      }}
                      className='flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground'
                    >
                      {thread.unread ? (
                        <MailOpenIcon className='size-3.5' />
                      ) : (
                        <MailIcon className='size-3.5' />
                      )}
                    </button>
                    <button
                      type='button'
                      aria-label='Delete thread'
                      title='Delete (#)'
                      onClick={(event) => {
                        event.stopPropagation()
                        props.onTrash(thread)
                      }}
                      className='flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
                    >
                      <Trash2Icon className='size-3.5' />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {(props.hasMore || (props.loading && props.threads.length > 0)) && (
          <div
            ref={loadMoreRef}
            className='flex min-h-10 items-center justify-center p-3 text-center text-xs text-muted-foreground'
          >
            {props.loading ? (
              <Loader2Icon
                aria-label='Loading more emails'
                className='size-4 motion-safe:animate-spin'
              />
            ) : (
              <Button size='sm' variant='outline' onClick={props.onLoadMore}>
                Load more
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
