import { ClockIcon, Loader2Icon, SearchIcon, XIcon } from 'lucide-react'

import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import type { EmailThreadSummary } from '../../../../schemas/email.schema'
import {
  AskEmailAgentButton,
  EmailAgentAnswer,
} from '../EmailAgentSearch/EmailAgentSearch'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import { useEmailShell } from '../emailData/emailData'
import { EmailListSkeleton } from '../EmailListSkeleton/EmailListSkeleton'
import { EmailThreadRow, Highlight } from '../EmailThreadRow/EmailThreadRow'
import type { EmailSearch } from '../useEmailSearch/useEmailSearch'
import { FILTERS } from '../utils/emailSearchState/emailSearchState'

const sectionTitle =
  'px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase'

/** Where to search (all mail or the inbox) and the quick filters. */
export function EmailSearchFilters(props: { search: EmailSearch; className?: string }) {
  const { search } = props
  const { touch } = useEmailShell()
  return (
    <div
      role='group'
      aria-label='Search filters'
      className={cn(
        'flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        props.className,
      )}
    >
      <div
        role='radiogroup'
        aria-label='Where to search'
        className='flex shrink-0 rounded-full bg-muted p-0.5'
      >
        {(
          [
            { id: 'all', label: 'All mail' },
            { id: 'inbox', label: 'Inbox' },
          ] as const
        ).map((option) => (
          <button
            key={option.id}
            type='button'
            role='radio'
            aria-checked={search.scope === option.id}
            onClick={() => search.setScope(option.id)}
            className={cn(
              'touch-manipulation rounded-full px-3 text-xs font-medium transition-colors',
              touch ? 'h-8' : 'h-6',
              search.scope === option.id
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {FILTERS.map((filter) => {
        const on = search.filters.includes(filter.id)
        return (
          <button
            key={filter.id}
            type='button'
            aria-pressed={on}
            onClick={() => search.toggleFilter(filter.id)}
            className={cn(
              'shrink-0 touch-manipulation rounded-full border text-xs font-medium transition-colors',
              touch ? 'h-9 px-3.5' : 'h-7 px-2.5',
              on
                ? 'border-primary bg-primary text-primary-foreground'
                : 'bg-card text-foreground hover:bg-muted active:bg-muted',
            )}
          >
            {filter.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Everything under the search field, the same in every shell: the agent offer
 * and answer, people, recent searches, then results with instant local hits
 * and paging.
 */
export function EmailSearchResults(props: {
  search: EmailSearch
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  selectedThreadId?: string | null
  /** Opens a result; shells that link to threads may leave it out. */
  onOpen?: (thread: EmailThreadSummary) => void
  /** Called after a query is chosen, so a touch shell can drop the keyboard. */
  onQueryChosen?: () => void
}) {
  const { search } = props
  const { touch } = useEmailShell()
  const choose = (value: string): void => {
    search.runQuery(value)
    props.onQueryChosen?.()
  }
  const listGap = touch ? 'gap-2' : 'gap-0.5'
  const card = 'flex flex-col overflow-hidden rounded-xl border bg-card'
  const cardRow = cn(
    'focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
    touch ? 'min-h-14 touch-manipulation active:bg-muted' : 'min-h-11 hover:bg-muted',
  )

  return (
    <div className='flex flex-col gap-5'>
      {search.query.trim() && !search.agentActive ? (
        <AskEmailAgentButton
          query={search.query}
          question={search.question}
          onAsk={() => {
            props.onQueryChosen?.()
            void search.askAgent(search.query)
          }}
        />
      ) : null}

      {search.agentActive && search.agent ? (
        <EmailAgentAnswer
          agent={search.agent}
          accountId={props.accountId}
          contactPhotoEmails={props.contactPhotoEmails}
          selectedThreadId={props.selectedThreadId}
          onOpen={props.onOpen}
          onRetry={() => {
            if (search.agent) void search.askAgent(search.agent.request)
          }}
          onLeave={() => {
            props.onQueryChosen?.()
            search.leaveAgent()
          }}
          onRunQuery={(value) => {
            search.leaveAgent()
            choose(value)
          }}
        />
      ) : null}

      {!search.agentActive && search.people.length > 0 ? (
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
                        <Highlight
                          text={person.name || person.email}
                          terms={search.terms}
                        />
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
      ) : null}

      {search.agentActive ? null : !search.active ? (
        search.recent.length > 0 ? (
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
        ) : (
          <div className='flex flex-col items-center gap-2 px-6 pt-10 text-center'>
            <span
              aria-hidden='true'
              className='flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground'
            >
              <SearchIcon className='size-5' />
            </span>
            <p className='text-sm font-medium'>Search all of your mail</p>
            <p className='text-xs text-pretty text-muted-foreground'>
              Type a name, subject or any words, or describe the email and ask the agent,
              like “the lease my landlord sent last spring”.
            </p>
          </div>
        )
      ) : (
        <section aria-label='Search results' className='flex flex-col gap-2'>
          <h2 aria-live='polite' className={sectionTitle}>
            {search.firstPageLoaded
              ? `${search.serverThreads.length}${search.hasMore ? '+' : ''} ${search.serverThreads.length === 1 ? 'result' : 'results'}`
              : search.local.length > 0
                ? 'In your inbox · searching more…'
                : 'Searching…'}
          </h2>
          {search.resultsError && !search.firstPageLoaded ? (
            <ErrorState
              message={search.resultsError}
              onRetry={() => void search.results.mutate()}
            />
          ) : search.shown.length === 0 ? (
            search.firstPageLoaded ? (
              <div className='flex flex-col items-center gap-3 px-6 pt-8 text-center'>
                <p className='text-sm text-pretty text-muted-foreground'>
                  No results
                  {search.trimmed ? (
                    <>
                      {' '}
                      for{' '}
                      <span className='font-medium text-foreground'>
                        “{search.trimmed}”
                      </span>
                    </>
                  ) : null}
                  {search.scope === 'inbox' ? ' in your inbox.' : '.'}
                </p>
                {search.scope === 'inbox' ? (
                  <button
                    data-search-result
                    type='button'
                    onClick={() => {
                      props.onQueryChosen?.()
                      search.setScope('all')
                    }}
                    className='h-9 touch-manipulation rounded-full border bg-card px-4 text-xs font-medium'
                  >
                    Search all mail
                  </button>
                ) : search.filters.length > 0 ? (
                  <button
                    data-search-result
                    type='button'
                    onClick={() => {
                      props.onQueryChosen?.()
                      search.clearFilters()
                    }}
                    className='h-9 touch-manipulation rounded-full border bg-card px-4 text-xs font-medium'
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
            ) : (
              <EmailListSkeleton />
            )
          ) : (
            <ul
              role='list'
              aria-label='Search results'
              className={cn(
                'flex flex-col transition-opacity',
                listGap,
                !search.firstPageLoaded && 'opacity-80',
              )}
            >
              {search.shown.map((thread) => (
                <li key={thread.id}>
                  <EmailThreadRow
                    accountId={props.accountId}
                    thread={thread}
                    terms={search.terms}
                    contactPhotoEmails={props.contactPhotoEmails}
                    selected={thread.id === props.selectedThreadId}
                    onOpen={(opened) => {
                      search.remember(search.query)
                      props.onOpen?.(opened)
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          {search.firstPageLoaded && search.hasMore ? (
            <button
              data-search-result
              type='button'
              disabled={search.loadingMore}
              onClick={search.loadMore}
              className={cn(
                'flex touch-manipulation items-center justify-center gap-2 rounded-xl border bg-card text-sm font-medium hover:bg-muted active:bg-muted disabled:opacity-60',
                touch ? 'h-11' : 'h-9',
              )}
            >
              {search.loadingMore ? (
                <Loader2Icon
                  aria-hidden='true'
                  className='size-4 motion-safe:animate-spin'
                />
              ) : null}
              {search.loadingMore ? 'Loading…' : 'Load more'}
            </button>
          ) : null}
        </section>
      )}
    </div>
  )
}
