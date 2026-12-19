import {
  ArchiveIcon,
  InboxIcon,
  MailIcon,
  MailOpenIcon,
  PenSquareIcon,
  RefreshCwIcon,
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
import { formatEmailDate, formatSenderName } from '../utils/emailApi/emailApi'

const FOLDERS: { id: EmailFolder; label: string; Icon: typeof InboxIcon }[] = [
  { id: 'inbox', label: 'Inbox', Icon: InboxIcon },
  { id: 'unread', label: 'Unread', Icon: MailIcon },
  { id: 'starred', label: 'Starred', Icon: StarIcon },
  { id: 'sent', label: 'Sent', Icon: SendIcon },
  { id: 'all', label: 'All', Icon: MailOpenIcon },
]

/**
 * Reusable inbox thread list with folder filters, search, hover quick actions
 * (archive, delete, read/unread, star), and pagination.
 */
export function EmailThreadList(props: {
  folder: EmailFolder
  onFolderChange: (folder: EmailFolder) => void
  searchInput: string
  onSearchInputChange: (value: string) => void
  onSearchSubmit: () => void
  threads: EmailThreadSummary[]
  selectedThreadId: string | null
  loading: boolean
  refreshing: boolean
  error: string | null
  hasMore: boolean
  onLoadMore: () => void
  onRefresh: () => void
  onCompose: () => void
  onSelectThread: (thread: EmailThreadSummary) => void
  onArchive: (thread: EmailThreadSummary) => void
  onTrash: (thread: EmailThreadSummary) => void
  onToggleUnread: (thread: EmailThreadSummary) => void
  onToggleStar: (thread: EmailThreadSummary) => void
}) {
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
              className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
            />
            <Input
              type='search'
              value={props.searchInput}
              onChange={(event) => props.onSearchInputChange(event.target.value)}
              placeholder='Search mail…'
              aria-label='Search mail'
              className='h-8 pl-8 text-xs'
            />
          </form>
          <Button
            size='icon-sm'
            variant='ghost'
            aria-label='Refresh inbox'
            title='Refresh'
            onClick={props.onRefresh}
            disabled={props.refreshing}
          >
            <RefreshCwIcon
              className={cn('size-3.5', props.refreshing && 'animate-spin')}
            />
          </Button>
          <Button
            size='sm'
            onClick={props.onCompose}
            aria-label='Compose email'
            title='Compose (c)'
          >
            <PenSquareIcon data-icon='inline-start' />
            Compose
          </Button>
        </div>

        <div
          role='group'
          aria-label='Email folders'
          className='flex items-center gap-0.5 overflow-x-auto'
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
                  'inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors',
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

      <div className='min-h-0 flex-1 overflow-y-auto'>
        {props.error ? (
          <div role='alert' className='p-4 text-xs text-destructive'>
            {props.error}
          </div>
        ) : props.loading && props.threads.length === 0 ? (
          <div className='flex flex-col gap-2 p-3'>
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className='h-16 w-full rounded-md' />
            ))}
          </div>
        ) : props.threads.length === 0 ? (
          <div className='flex flex-col items-center justify-center gap-2 px-6 py-12 text-center'>
            <InboxIcon className='size-6 text-muted-foreground/60' />
            <p className='text-sm font-medium'>All caught up</p>
            <p className='text-xs text-muted-foreground'>
              No threads match this folder or search.
            </p>
          </div>
        ) : (
          <ul className='divide-y divide-border/60'>
            {props.threads.map((thread) => {
              const selected = thread.id === props.selectedThreadId
              const { name: sender } = formatSenderName({ from: thread.from })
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
                      'flex cursor-pointer flex-col gap-0.5 px-3 py-2.5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:bg-accent/60',
                      selected && 'bg-accent/80',
                    )}
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <div className='flex min-w-0 items-center gap-1.5'>
                        <span
                          aria-hidden='true'
                          className={cn(
                            'size-1.5 shrink-0 rounded-full',
                            thread.unread ? 'bg-primary' : 'bg-transparent',
                          )}
                        />
                        <span
                          className={cn(
                            'truncate text-xs',
                            thread.unread
                              ? 'font-semibold text-foreground'
                              : 'font-medium text-foreground/80',
                          )}
                        >
                          {sender}
                        </span>
                        {thread.messageCount > 1 && (
                          <span className='shrink-0 rounded bg-muted px-1 text-[10px] tabular-nums text-muted-foreground'>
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
                        'truncate pl-3 text-xs',
                        thread.unread
                          ? 'font-semibold text-foreground'
                          : 'text-foreground/90',
                      )}
                    >
                      {thread.subject}
                    </p>
                    <p className='truncate pl-3 text-[11px] text-muted-foreground'>
                      {thread.snippet}
                    </p>
                  </div>

                  {/* Hover quick actions */}
                  <div className='pointer-events-none absolute top-2 right-2 flex items-center gap-0.5 rounded-md border border-border bg-background/95 p-0.5 opacity-0 shadow-sm transition-opacity group-hover:pointer-events-auto group-hover:opacity-100'>
                    <button
                      type='button'
                      aria-label={thread.starred ? 'Unstar thread' : 'Star thread'}
                      title={thread.starred ? 'Unstar (s)' : 'Star (s)'}
                      onClick={(event) => {
                        event.stopPropagation()
                        props.onToggleStar(thread)
                      }}
                      className='flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground'
                    >
                      <StarIcon
                        className={cn(
                          'size-3.5',
                          thread.starred && 'fill-amber-400 text-amber-400',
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
                      className='flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground'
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
                      className='flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground'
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
                      className='flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
                    >
                      <Trash2Icon className='size-3.5' />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {props.hasMore && (
          <div className='p-3 text-center'>
            <Button size='sm' variant='outline' onClick={props.onLoadMore}>
              Load more
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
