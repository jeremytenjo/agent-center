import { ClockIcon, SearchIcon, XIcon } from 'lucide-react'

import { cn } from 'cn'
import { EmailContactAvatar } from '../../EmailContactAvatar/EmailContactAvatar'
import { useEmailShell } from '../../emailData/emailData'
import { Highlight } from '../../EmailThreadRow/EmailThreadRow'
import type { EmailSearch } from '../../useEmailSearch/useEmailSearch'

export const sectionTitle =
  'px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase'
const card = 'flex flex-col overflow-hidden rounded-xl border bg-card'

export function cardRowClass(touch: boolean) {
  return cn(
    'focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
    touch ? 'min-h-14 touch-manipulation active:bg-muted' : 'min-h-11 hover:bg-muted',
  )
}

export function SearchPeople(props: {
  search: EmailSearch
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  choose: (value: string) => void
}) {
  const { search, choose } = props
  const cardRow = cardRowClass(useEmailShell().touch)
  return (
    <section aria-label='People' className='flex flex-col gap-2'>
      <h2 className={sectionTitle}>People</h2>
      <ul role='list' className={card}>
        {search.people.map((person) => {
          const normalized = person.email.trim().toLowerCase()
          return (
            <li key={person.email} className='border-b last:border-b-0'>
              <button
                data-search-result
                type='button'
                onClick={() => choose(`from:${person.email}`)}
                className={cn(
                  'flex w-full items-center gap-3 px-4 py-2 text-left',
                  cardRow,
                )}
              >
                <EmailContactAvatar
                  accountId={props.accountId}
                  name={person.name || person.email}
                  email={normalized}
                  hasPhoto={Boolean(
                    normalized && props.contactPhotoEmails?.has(normalized),
                  )}
                  size='md'
                />
                <span className='flex min-w-0 flex-1 flex-col'>
                  <span className='truncate text-sm font-medium'>
                    <Highlight text={person.name || person.email} terms={search.terms} />
                  </span>
                  <span className='truncate text-xs text-muted-foreground'>
                    <Highlight text={person.email} terms={search.terms} />
                  </span>
                </span>
                <span className='shrink-0 text-xs text-muted-foreground'>
                  Emails from
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function RecentSearches(props: {
  search: EmailSearch
  choose: (value: string) => void
}) {
  const { search, choose } = props
  const { touch } = useEmailShell()
  const cardRow = cardRowClass(touch)
  return (
    <section aria-label='Recent searches' className='flex flex-col gap-2'>
      <div className='flex items-center justify-between px-1'>
        <h2 className={sectionTitle.replace('px-1 ', '')}>Recent</h2>
        <button
          type='button'
          onClick={search.clearRecent}
          className='touch-manipulation text-xs font-medium text-primary hover:underline'
        >
          Clear
        </button>
      </div>
      <ul role='list' className={card}>
        {search.recent.map((item) => (
          <li key={item} className='flex items-center border-b last:border-b-0'>
            <button
              data-search-result
              type='button'
              onClick={() => choose(item)}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-3 px-4 text-left',
                cardRow,
              )}
            >
              <ClockIcon
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground'
              />
              <span className='truncate text-sm'>{item}</span>
            </button>
            <button
              type='button'
              aria-label={`Remove ${item} from recent searches`}
              onClick={() => search.removeRecent(item)}
              className={cn(
                'flex shrink-0 touch-manipulation items-center justify-center text-muted-foreground hover:text-foreground',
                touch ? 'size-12' : 'size-10',
              )}
            >
              <XIcon className='size-4' />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function SearchPrompt() {
  return (
    <div className='flex flex-col items-center gap-2 px-6 pt-10 text-center'>
      <span
        aria-hidden='true'
        className='flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground'
      >
        <SearchIcon className='size-5' />
      </span>
      <p className='text-sm font-medium'>Search all of your mail</p>
      <p className='text-xs text-pretty text-muted-foreground'>
        Type a name, subject or any words, or describe the email and ask the agent, like
        “the lease my landlord sent last spring”.
      </p>
    </div>
  )
}
