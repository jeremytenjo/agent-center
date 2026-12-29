import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  ArchiveIcon,
  InboxIcon,
  Loader2Icon,
  MailIcon,
  MailOpenIcon,
  MessageCircleMoreIcon,
  SendIcon,
  StarIcon,
} from 'lucide-react'

import { SwipeActionRow } from '../../../../components/ui/SwipeActionRow/SwipeActionRow'
import { PinnedConversationSections } from '../../../conversations/ui/ConversationSection/ConversationSection'
import { Button } from '../../../../components/ui/button'
import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from 'cn'
import type { EmailFolder, EmailThreadSummary } from '../../../../schemas/email.schema'
import { useEmailShell } from '../emailData/emailData'
import { EmailListSkeleton } from '../EmailListSkeleton/EmailListSkeleton'
import { EmailThreadRow, type EmailRowActions } from '../EmailThreadRow/EmailThreadRow'
import type { EmailInbox } from '../useEmailInbox/useEmailInbox'

export const EMAIL_FOLDERS: { id: EmailFolder; label: string; Icon: typeof InboxIcon }[] =
  [
    { id: 'inbox', label: 'Inbox', Icon: InboxIcon },
    { id: 'unread', label: 'Unread', Icon: MailIcon },
    { id: 'starred', label: 'Starred', Icon: StarIcon },
    { id: 'sent', label: 'Sent', Icon: SendIcon },
    { id: 'all', label: 'All', Icon: MailOpenIcon },
  ]

/** The folders every shell offers. */
export function EmailFolderPicker(props: {
  folder: EmailFolder
  onChange: (folder: EmailFolder) => void
  className?: string
}) {
  const { touch } = useEmailShell()
  return (
    <div
      role='group'
      aria-label='Email folders'
      className={cn(
        'flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        props.className,
      )}
    >
      {EMAIL_FOLDERS.map(({ id, label, Icon }) => {
        const active = props.folder === id
        return (
          <button
            key={id}
            type='button'
            aria-pressed={active}
            onClick={() => props.onChange(id)}
            className={cn(
              'inline-flex shrink-0 touch-manipulation items-center gap-1 rounded-full text-xs transition-colors',
              touch ? 'h-9 px-3.5' : 'px-2.5 py-1',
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
  )
}

const emptyText: Record<EmailFolder, string> = {
  inbox: 'Your inbox is empty.',
  unread: 'No unread conversations.',
  starred: 'No starred conversations.',
  sent: 'Nothing sent yet.',
  all: 'No conversations yet.',
  trash: 'Trash is empty.',
}

/** A folder with no conversations. */
function EmptyFolder(props: { folder: EmailFolder }) {
  return (
    <div className='flex flex-col items-center justify-center gap-2 px-6 py-12 text-center'>
      <MessageCircleMoreIcon
        aria-hidden='true'
        className='size-6 text-muted-foreground/60'
      />
      <p className='text-sm font-medium'>All caught up</p>
      <p className='text-xs text-pretty text-muted-foreground'>
        {emptyText[props.folder]}
      </p>
    </div>
  )
}

/** The paging sentinel below the rows: a spinner while loading, or Load more on desktop. */
function LoadMore(props: {
  sentinelRef: RefObject<HTMLDivElement | null>
  loading: boolean
  touch: boolean
  onLoadMore: () => void
}) {
  return (
    <div
      ref={props.sentinelRef}
      className='flex min-h-10 items-center justify-center p-3 text-xs text-muted-foreground'
    >
      {props.loading ? (
        <Loader2Icon
          aria-label='Loading more emails'
          className='size-4 motion-safe:animate-spin'
        />
      ) : props.touch ? null : (
        <Button size='sm' variant='outline' onClick={props.onLoadMore}>
          Load more
        </Button>
      )}
    </div>
  )
}

/** Keep a deleted row visible only while it collapses. The request and Undo
 * continue immediately, and a restored thread cancels the animation. */
function useTrashExit(props: {
  inbox: EmailInbox
  accountId: string
  folder: EmailFolder
}) {
  const { threads, settled } = props.inbox
  const previous = useRef(threads)
  const row = useRef<HTMLLIElement>(null)
  const [exit, setExit] = useState<{
    thread: EmailThreadSummary
    index: number
    folder: EmailFolder
  } | null>(null)
  const deletedId =
    settled?.action === 'trash' && settled.accountId === props.accountId
      ? settled.id
      : null
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = threads
    if (!deletedId || threads.some((thread) => thread.id === deletedId)) {
      setExit(null)
      return
    }
    const index = last.findIndex((thread) => thread.id === deletedId)
    if (index >= 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      setExit({ thread: last[index]!, index, folder: props.folder })
  }, [threads, deletedId, props.folder])

  const exiting =
    exit &&
    exit.folder === props.folder &&
    exit.thread.id === deletedId &&
    !threads.some((thread) => thread.id === deletedId)
      ? exit
      : null
  useLayoutEffect(() => {
    if (!exiting || !row.current) return
    const animation = row.current.animate(
      [
        {
          height: row.current.offsetHeight + 'px',
          opacity: 1,
          transform: 'translateX(0)',
        },
        { height: '0px', opacity: 0, transform: 'translateX(-12px)' },
      ],
      { duration: 200, easing: 'ease-in-out', fill: 'forwards' },
    )
    animation.onfinish = () => setExit(null)
    return () => animation.cancel()
  }, [exiting])

  const items = exiting ? threads.slice() : threads
  if (exiting) items.splice(exiting.index, 0, exiting.thread)
  return {
    items,
    exitingId: exiting?.thread.id,
    row,
  }
}

/**
 * A folder's conversations in every shell: loading, error, empty, rows and
 * paging as you scroll. A shell may wrap each row (the phone adds swipe).
 */
export function EmailInboxList(props: {
  inbox: EmailInbox
  accountId: string
  folder: EmailFolder
  contactPhotoEmails?: ReadonlySet<string>
  selectedThreadId?: string | null
  onOpen?: (thread: EmailThreadSummary) => void
  actions?: EmailRowActions
  /** Wraps a row in its own list item (the phone's swipe row is one). */
  wrapRow?: (thread: EmailThreadSummary, row: ReactNode) => ReactNode
  /** Scroll container for paging; the viewport when left out. */
  scrollRef?: RefObject<HTMLElement | null>
  /** Selection mode: the selected ids, and a tap toggling one. */
  selection?: {
    ids: ReadonlySet<string>
    onToggle: (thread: EmailThreadSummary) => void
  } | null
}) {
  const { touch } = useEmailShell()
  const { inbox } = props
  const sentinelRef = useRef<HTMLDivElement>(null)
  const { hasMore, loadingMore, loadMore } = inbox
  const { items, exitingId, row: exitRow } = useTrashExit(props)
  const count = items.length

  // Row refs attach before the layout effect records the new list. Keep the
  // initial load, folder switches and older pages still.
  const previous = useRef<{
    accountId: string
    folder: EmailFolder
    ids: Set<string>
  } | null>(null)
  useLayoutEffect(() => {
    previous.current =
      inbox.loading || inbox.error
        ? null
        : {
            accountId: props.accountId,
            folder: props.folder,
            ids: new Set(inbox.threads.map((thread) => thread.id)),
          }
  }, [props.accountId, props.folder, inbox.loading, inbox.error, inbox.threads])

  function animateSentRow(row: HTMLLIElement | null, thread: EmailThreadSummary) {
    const last = previous.current
    if (
      !row ||
      last?.accountId !== props.accountId ||
      last.folder !== props.folder ||
      last.ids.has(thread.id) ||
      thread.messageCount !== 1 ||
      !thread.labelIds.includes('SENT') ||
      !inbox.list.data?.[0]?.threads.includes(thread) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    row.animate(
      [
        { opacity: 0, transform: 'translateY(-8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 220, easing: 'ease-out' },
    )
  }

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !hasMore || loadingMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore()
      },
      { root: props.scrollRef?.current ?? null, rootMargin: '320px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loadMore, count, props.scrollRef])

  if (inbox.error && count === 0)
    return <ErrorState message={inbox.error} onRetry={() => void inbox.refresh()} />
  if (inbox.loading) return <EmailListSkeleton />
  if (count === 0) return <EmptyFolder folder={props.folder} />

  return (
    <>
      <div className={cn('flex flex-col gap-3', touch ? 'px-3 py-1.5' : 'px-2')}>
        <PinnedConversationSections
          items={items}
          isPinned={(thread) => thread.starred}
          pinnedLabel='Starred'
          label='Emails'
          listClassName={touch ? 'phone-swipe-list gap-2' : 'gap-0.5'}
          renderItem={(thread) => {
            const exiting = thread.id === exitingId
            const row = (
              <EmailThreadRow
                accountId={props.accountId}
                thread={thread}
                contactPhotoEmails={props.contactPhotoEmails}
                selected={thread.id === props.selectedThreadId}
                onOpen={props.onOpen}
                actions={props.actions}
                selection={
                  props.selection
                    ? {
                        checked: props.selection.ids.has(thread.id),
                        onToggle: props.selection.onToggle,
                      }
                    : undefined
                }
              />
            )
            return props.wrapRow ? (
              <Fragment key={thread.id}>{props.wrapRow(thread, row)}</Fragment>
            ) : (
              <li
                key={thread.id}
                inert={exiting}
                className={exiting ? 'overflow-hidden' : undefined}
                ref={exiting ? exitRow : (row) => animateSentRow(row, thread)}
              >
                <SwipeActionRow
                  enabled={touch && Boolean(props.actions)}
                  paused={Boolean(props.selection)}
                  label='Archive'
                  icon={<ArchiveIcon className='size-4' />}
                  onSwipe={() => props.actions?.onArchive(thread)}
                >
                  {row}
                </SwipeActionRow>
              </li>
            )
          }}
        />
      </div>
      {hasMore || loadingMore ? (
        <LoadMore
          sentinelRef={sentinelRef}
          loading={loadingMore}
          touch={touch}
          onLoadMore={loadMore}
        />
      ) : null}
      {inbox.error && count > 0 ? (
        <ErrorState message={inbox.error} onRetry={() => void inbox.refresh()} />
      ) : null}
    </>
  )
}
