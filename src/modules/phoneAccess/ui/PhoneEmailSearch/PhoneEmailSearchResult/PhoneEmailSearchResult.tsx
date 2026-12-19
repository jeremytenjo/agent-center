import type { ReactNode } from 'react'
import { ChevronRight, SparklesIcon, StarIcon } from 'lucide-react'

import { Badge } from '../../../../../components/ui/badge'
import { cn } from '../../../../../lib/utils'
import type { EmailThreadSummary } from '../../../../../schemas/email.schema'
import {
  EmailContactAvatar,
  emailThreadPath,
  extractEmailAddress,
  formatEmailDate,
  formatSenderName,
} from '../../../../email/ui'
import { phoneHref } from '../../phoneRoute/phoneRoute'
import { preloadPhoneEndpoint } from '../../utils/phoneSwr/phoneSwr'

export function Highlight(props: { text: string; terms: string[] }): ReactNode {
  if (props.terms.length === 0 || !props.text) return props.text
  const escaped = props.terms
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = new RegExp(`(${escaped.join('|')})`, 'gi')
  const parts = props.text.split(pattern)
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

/** One search result: the thread row, its highlighted matches and an optional agent reason. */
export function SearchResultRow(props: {
  accountId: string
  thread: EmailThreadSummary
  terms: string[]
  contactPhotoEmails?: ReadonlySet<string>
  reason?: string
  onOpen: () => void
}) {
  const { thread, terms } = props
  const sender = formatSenderName({ from: thread.from }).name
  const senderEmail = extractEmailAddress({ raw: thread.from }).email
  const hasPhoto = Boolean(senderEmail && props.contactPhotoEmails?.has(senderEmail))
  const date = formatEmailDate({ date: thread.date }).label
  return (
    <li>
      <a
        href={phoneHref({
          name: 'emailThread',
          accountId: props.accountId,
          threadId: thread.id,
        })}
        onClick={props.onOpen}
        onPointerDown={() =>
          preloadPhoneEndpoint({
            scope: 'personal',
            path: emailThreadPath({ accountId: props.accountId, threadId: thread.id }),
          })
        }
        className='flex min-h-20 touch-manipulation items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:bg-muted'
      >
        <span className='flex shrink-0 items-center gap-1.5'>
          <span
            aria-label={thread.unread ? 'Unread' : undefined}
            aria-hidden={thread.unread ? undefined : 'true'}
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
          />
        </span>
        <span className='flex min-w-0 flex-1 flex-col gap-1'>
          <span className='flex items-center gap-2'>
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-sm',
                thread.unread ? 'font-semibold' : 'font-medium',
              )}
            >
              <Highlight text={sender} terms={terms} />
            </span>
            {thread.starred ? (
              <StarIcon
                aria-label='Starred'
                className='size-3.5 shrink-0 fill-warning text-warning'
              />
            ) : null}
            {thread.messageCount > 1 ? (
              <Badge variant='secondary' className='px-1.5 text-[11px]'>
                {thread.messageCount}
              </Badge>
            ) : null}
            <span className='shrink-0 text-xs text-muted-foreground'>{date}</span>
          </span>
          <span
            className={cn(
              'truncate text-sm',
              thread.unread ? 'font-medium text-foreground' : 'text-foreground/90',
            )}
          >
            <Highlight text={thread.subject || '(No subject)'} terms={terms} />
          </span>
          {thread.snippet ? (
            <span className='line-clamp-2 text-xs text-muted-foreground'>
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
        <ChevronRight
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground'
        />
      </a>
    </li>
  )
}
