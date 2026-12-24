import { Loader2Icon } from 'lucide-react'

import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from 'cn'
import type { EmailThreadSummary } from '../../../../schemas/email.schema'
import {
  AskEmailAgentButton,
  EmailAgentAnswer,
} from '../EmailAgentSearch/EmailAgentSearch'
import { useEmailShell } from '../emailData/emailData'
import { EmailListSkeleton } from '../EmailListSkeleton/EmailListSkeleton'
import { EmailThreadRow } from '../EmailThreadRow/EmailThreadRow'
import type { EmailSearch } from '../useEmailSearch/useEmailSearch'
import {
  RecentSearches,
  SearchPeople,
  SearchPrompt,
  sectionTitle,
} from './EmailSearchSuggestions/EmailSearchSuggestions'
import { FILTERS } from '../utils/emailSearchState/emailSearchState'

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
type EmailSearchResultsProps = {
  search: EmailSearch
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  selectedThreadId?: string | null
  /** Opens a result; shells that link to threads may leave it out. */
  onOpen?: (thread: EmailThreadSummary) => void
  /** Called after a query is chosen, so a touch shell can drop the keyboard. */
  onQueryChosen?: () => void
}

export function EmailSearchResults(props: EmailSearchResultsProps) {
  const { search } = props
  const choose = (value: string): void => {
    search.runQuery(value)
    props.onQueryChosen?.()
  }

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
        <SearchPeople
          search={search}
          accountId={props.accountId}
          contactPhotoEmails={props.contactPhotoEmails}
          choose={choose}
        />
      ) : null}

      {search.agentActive ? null : !search.active ? (
        search.recent.length > 0 ? (
          <RecentSearches search={search} choose={choose} />
        ) : (
          <SearchPrompt />
        )
      ) : (
        <SearchResultsSection {...props} />
      )}
    </div>
  )
}

/** Results with instant local hits while the server pages in. */
function SearchResultsSection(props: EmailSearchResultsProps) {
  const { search } = props
  const { touch } = useEmailShell()
  const listGap = touch ? 'gap-2' : 'gap-0.5'
  return (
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
          <NoSearchResults search={search} onQueryChosen={props.onQueryChosen} />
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
            <Loader2Icon aria-hidden='true' className='size-4 motion-safe:animate-spin' />
          ) : null}
          {search.loadingMore ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
    </section>
  )
}

function NoSearchResults(props: { search: EmailSearch; onQueryChosen?: () => void }) {
  const { search } = props
  return (
    <div className='flex flex-col items-center gap-3 px-6 pt-8 text-center'>
      <p className='text-sm text-pretty text-muted-foreground'>
        No results
        {search.trimmed ? (
          <>
            {' '}
            for <span className='font-medium text-foreground'>“{search.trimmed}”</span>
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
  )
}
