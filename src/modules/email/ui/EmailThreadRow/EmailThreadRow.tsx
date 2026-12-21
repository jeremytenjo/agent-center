import type { ReactNode } from 'react'
import {
  ArchiveIcon,
  ChevronRight,
  MailIcon,
  MailOpenIcon,
  SparklesIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react'

import { cn } from '../../../../lib/utils'
import type { EmailThreadSummary } from '../../../../schemas/email.schema'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import { useEmailShell } from '../emailData/emailData'
import {
  formatEmailDate,
  formatSenderName,
  formatThreadTitle,
} from '../utils/emailApi/emailApi'
import { extractEmailAddress } from '../utils/messageFormatting/messageFormatting'

/** Wraps each search term in a mark so the reason a result matched is visible. */
export function Highlight(props: { text: string; terms?: string[] }): ReactNode {
  const terms = props.terms ?? []
  if (terms.length === 0 || !props.text) return props.text
  const escaped = terms
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const parts = props.text.split(new RegExp(`(${escaped.join('|')})`, 'gi'))
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className='rounded-sm bg-primary/25 px-0.5 text-foreground'>
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

/** Quick actions a row offers on hover (desktop) — the same ones the thread has. */
export type EmailRowActions = {
  onArchive: (thread: EmailThreadSummary) => void
  onTrash: (thread: EmailThreadSummary) => void
  onToggleUnread: (thread: EmailThreadSummary) => void
  onToggleStar: (thread: EmailThreadSummary) => void
}

const actionButton =
  'flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground'

function HoverActions(props: { thread: EmailThreadSummary; actions: EmailRowActions }) {
  const { thread, actions } = props
  const run =
    (action: (thread: EmailThreadSummary) => void) =>
    (event: React.MouseEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      action(thread)
    }
  return (
    <div className='pointer-events-none absolute right-2 bottom-1 flex items-center gap-0.5 rounded-full border border-border bg-background/95 p-0.5 opacity-0 shadow-sm transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100'>
      <button
        type='button'
        aria-label={thread.starred ? 'Unstar thread' : 'Star thread'}
        title={thread.starred ? 'Unstar (s)' : 'Star (s)'}
        onClick={run(actions.onToggleStar)}
        className={actionButton}
      >
        <StarIcon
          className={cn('size-3.5', thread.starred && 'fill-warning text-warning')}
        />
      </button>
      <button
        type='button'
        aria-label='Archive thread'
        title='Archive (e)'
        onClick={run(actions.onArchive)}
        className={actionButton}
      >
        <ArchiveIcon className='size-3.5' />
      </button>
      <button
        type='button'
        aria-label={thread.unread ? 'Mark as read' : 'Mark as unread'}
        title={thread.unread ? 'Mark as read (u)' : 'Mark as unread (u)'}
        onClick={run(actions.onToggleUnread)}
        className={actionButton}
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
        onClick={run(actions.onTrash)}
        className={cn(actionButton, 'hover:bg-destructive/10 hover:text-destructive')}
      >
        <Trash2Icon className='size-3.5' />
      </button>
    </div>
  )
}

/**
 * One conversation in a list, search result or agent pick, in every shell:
 * unread dot, avatar, sender, star, message count, date, subject, snippet,
 * highlighted search terms and the agent's reason. Touch shells get a card
 * that links to the thread; desktop gets a compact row with hover actions.
 */
export function EmailThreadRow(props: {
  accountId: string
  thread: EmailThreadSummary
  contactPhotoEmails?: ReadonlySet<string>
  terms?: string[]
  reason?: string
  selected?: boolean
  onOpen?: (thread: EmailThreadSummary) => void
  actions?: EmailRowActions
}) {
  const shell = useEmailShell()
  const { thread, terms } = props
  // The photo is the latest sender's; the title names everyone but you.
  const sender = formatSenderName({ from: thread.from }).name
  const { title } = formatThreadTitle({
    participants: thread.participants,
    from: thread.from,
  })
  const senderEmail = extractEmailAddress({ raw: thread.from }).email
  const hasPhoto = Boolean(senderEmail && props.contactPhotoEmails?.has(senderEmail))
  const date = formatEmailDate({ date: thread.date }).label
  const touch = shell.touch
  const hoverActionSpacing =
    props.actions && !touch && 'group-focus-within:pr-28 group-hover:pr-28'
  const href = shell.threadHref?.({ accountId: props.accountId, threadId: thread.id })

  const content = (
    <>
      {thread.unread ? (
        <span
          aria-label='Unread'
          className='pointer-events-none absolute top-1/2 left-1.5 size-2 -translate-y-1/2 rounded-full bg-info'
        />
      ) : null}
      <EmailContactAvatar
        accountId={props.accountId}
        name={sender}
        email={senderEmail}
        hasPhoto={hasPhoto}
        size='lg'
        selected={props.selected}
      />
      <span className={cn('flex min-w-0 flex-1 flex-col', touch ? 'gap-1' : 'gap-0.5')}>
        <span className='flex items-center gap-2'>
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-sm',
              thread.unread ? 'font-semibold text-foreground' : 'font-medium',
            )}
          >
            <Highlight text={title} terms={terms} />
          </span>
          {thread.starred ? (
            <StarIcon
              aria-label='Starred'
              className='size-3.5 shrink-0 fill-warning text-warning'
            />
          ) : null}
          {thread.messageCount > 1 ? (
            <span className='shrink-0 rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground'>
              {thread.messageCount}
            </span>
          ) : null}
          <span className='shrink-0 text-xs tabular-nums text-muted-foreground'>
            {date}
          </span>
        </span>
        <span
          className={cn(
            'truncate',
            touch ? 'text-sm' : 'text-xs',
            thread.unread ? 'font-medium text-foreground' : 'text-foreground/85',
            hoverActionSpacing,
          )}
        >
          <Highlight text={thread.subject || '(No subject)'} terms={terms} />
        </span>
        {thread.snippet ? (
          <span
            className={cn(
              'text-xs text-muted-foreground',
              terms?.length ? 'line-clamp-2' : 'truncate',
              hoverActionSpacing,
            )}
          >
            <Highlight text={thread.snippet} terms={terms} />
          </span>
        ) : null}
        {props.reason ? (
          <span className='flex items-start gap-1.5 text-xs text-pretty text-primary'>
            <SparklesIcon aria-hidden='true' className='mt-0.5 size-3 shrink-0' />
            <span>{props.reason}</span>
          </span>
        ) : null}
      </span>
      {touch ? (
        <ChevronRight
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground'
        />
      ) : null}
    </>
  )

  const className = touch
    ? 'relative flex min-h-20 w-full touch-manipulation items-center gap-3 rounded-xl border bg-card py-3 pr-3.5 pl-5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:bg-muted'
    : cn(
        'relative flex w-full cursor-pointer items-center gap-2.5 rounded-xl py-2.5 pr-2.5 pl-5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:bg-accent/60',
        props.actions && 'min-h-18',
        props.selected && 'bg-accent',
      )

  return (
    <div className='group relative'>
      {href ? (
        <a
          data-search-result
          href={href}
          onClick={() => props.onOpen?.(thread)}
          onPointerDown={() =>
            shell.preloadThread?.({ accountId: props.accountId, threadId: thread.id })
          }
          aria-current={props.selected ? 'true' : undefined}
          className={className}
        >
          {content}
        </a>
      ) : (
        <button
          data-search-result
          type='button'
          onClick={() => props.onOpen?.(thread)}
          aria-current={props.selected ? 'true' : undefined}
          className={className}
        >
          {content}
        </button>
      )}
      {props.actions && !touch ? (
        <HoverActions thread={thread} actions={props.actions} />
      ) : null}
    </div>
  )
}
