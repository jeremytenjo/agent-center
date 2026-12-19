import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import useSWRInfinite from 'swr/infinite'
import {
  ChevronRight,
  ClockIcon,
  Loader2Icon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from 'lucide-react'

import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import { apiGet } from '../../../../utils/api'
import type {
  EmailContactSearch,
  EmailThreadSummary,
} from '../../../../schemas/email.schema'
import {
  EmailContactAvatar,
  emailContactsPath,
  emailThreadsPath,
  formatSenderName,
  searchEmailWithAgent,
  type EmailThreadsResponse,
} from '../../../email/ui'
import { PhoneEmailInboxSkeleton } from '../PhoneEmailSkeleton/PhoneEmailSkeleton'
import {
  DEBOUNCE_MS,
  emptySearch,
  FILTERS,
  looksLikeQuestion,
  matchLoadedThreads,
  readRecent,
  readStoredEmailSearch,
  RECENT_LIMIT,
  saveStoredSearch,
  searchTerms,
  writeRecent,
  type AgentState,
  type FilterId,
  type PhoneEmailSearchScope,
} from './emailSearchState/emailSearchState'
import { AgentAnswerView } from './PhoneEmailAgentAnswer/PhoneEmailAgentAnswer'
import {
  Highlight,
  SearchResultRow,
} from './PhoneEmailSearchResult/PhoneEmailSearchResult'

export { readStoredEmailSearch } from './emailSearchState/emailSearchState'

const addressOf = (from: string): { email: string; name: string } => {
  const match = /<([^>]+)>/.exec(from)
  const email = (match?.[1] ?? from).trim()
  return { email, name: formatSenderName({ from }).name }
}

/** Full-screen email search for the phone: Gmail search with instant local hits, people, filters and recents. */
export function PhoneEmailSearch(props: {
  accountId: string
  accountLabel: string
  loadedThreads: EmailThreadSummary[]
  contactPhotoEmails?: ReadonlySet<string>
  onClose: () => void
}) {
  const [initial] = useState(() => readStoredEmailSearch())
  const [query, setQuery] = useState(initial.query)
  const [debounced, setDebounced] = useState(initial.query)
  const [filters, setFilters] = useState<FilterId[]>(initial.filters)
  const [scope, setScope] = useState<PhoneEmailSearchScope>(initial.scope)
  const [recent, setRecent] = useState<string[]>(() => readRecent())
  const [agent, setAgent] = useState<AgentState | null>(() =>
    initial.agent ? { status: 'done', ...initial.agent } : null,
  )
  const agentRun = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (query === debounced) return
    const timer = window.setTimeout(() => setDebounced(query), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query, debounced])

  useEffect(() => {
    saveStoredSearch({
      open: true,
      query,
      filters,
      scope,
      ...(agent?.status === 'done'
        ? { agent: { request: agent.request, result: agent.result } }
        : {}),
    })
  }, [query, filters, scope, agent])

  useEffect(
    () => () => {
      agentRun.current += 1
    },
    [],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const close = (): void => {
    saveStoredSearch(emptySearch)
    props.onClose()
  }

  const trimmed = debounced.trim()
  const gmailQuery = [
    trimmed,
    ...filters.map((id) => FILTERS.find((f) => f.id === id)!.operator),
  ]
    .filter(Boolean)
    .join(' ')
  const active = gmailQuery.length > 0
  const { terms } = searchTerms({ query: trimmed })

  const results = useSWRInfinite<EmailThreadsResponse>(
    (index, previous: EmailThreadsResponse | null) => {
      if (!active) return null
      if (index > 0 && !previous?.nextPageToken) return null
      return [
        'personal',
        emailThreadsPath({
          accountId: props.accountId,
          folder: scope,
          query: gmailQuery,
          ...(index > 0 && previous?.nextPageToken
            ? { pageToken: previous.nextPageToken }
            : {}),
        }),
      ] as [string, string]
    },
    ([, path]: [string, string]) => apiGet<EmailThreadsResponse>({ path }),
    { revalidateFirstPage: false, revalidateOnFocus: false },
  )

  const peopleQuery = query.trim()
  const contactsKey =
    peopleQuery.length >= 2 && !/[:"]/.test(peopleQuery) && peopleQuery.length < 100
      ? ([
          'personal',
          emailContactsPath({ accountId: props.accountId, query: peopleQuery }),
        ] as [string, string])
      : null
  const contacts = useSWR<EmailContactSearch>(
    contactsKey,
    ([, path]: [string, string]) => apiGet<EmailContactSearch>({ path }),
    { revalidateOnFocus: false, keepPreviousData: true, shouldRetryOnError: false },
  )

  const people = useMemo(() => {
    if (!contactsKey) return []
    const needle = peopleQuery.toLowerCase()
    const seen = new Set<string>()
    const list: { email: string; name: string }[] = []
    const add = (person: { email: string; name: string }): void => {
      const key = person.email.toLowerCase()
      if (!key.includes('@') || seen.has(key)) return
      seen.add(key)
      list.push(person)
    }
    for (const thread of props.loadedThreads) {
      const person = addressOf(thread.from)
      if (`${person.name} ${person.email}`.toLowerCase().includes(needle)) add(person)
    }
    if (contacts.data?.status === 'ok')
      for (const person of contacts.data.contacts) add(person)
    return list.slice(0, 4)
  }, [contactsKey, peopleQuery, props.loadedThreads, contacts.data])

  const local = useMemo(
    () =>
      matchLoadedThreads({ threads: props.loadedThreads, query: trimmed, filters })
        .threads,
    [props.loadedThreads, trimmed, filters],
  )

  const pages = results.data ?? []
  const serverThreads = pages.flatMap((page) => page.threads)
  const firstPageLoaded = pages.length > 0
  const typing = query.trim() !== trimmed
  const searching = active && (!firstPageLoaded || results.isValidating || typing)
  const shown = firstPageLoaded ? serverThreads : local
  const hasMore = Boolean(pages.at(-1)?.nextPageToken)
  const loadingMore = results.isValidating && results.size > pages.length

  const remember = (value: string): void => {
    const text = value.trim()
    if (!text) return
    const next = [
      text,
      ...recent.filter((item) => item.toLowerCase() !== text.toLowerCase()),
    ].slice(0, RECENT_LIMIT)
    setRecent(next)
    writeRecent(next)
  }

  const runQuery = (value: string): void => {
    setQuery(value)
    setDebounced(value)
    remember(value)
    inputRef.current?.blur()
  }

  const askAgent = async (value: string): Promise<void> => {
    const request = value.trim()
    if (!request) return
    const run = ++agentRun.current
    inputRef.current?.blur()
    remember(request)
    setAgent({ request, status: 'running' })
    try {
      const result = await searchEmailWithAgent({ accountId: props.accountId, request })
      if (run === agentRun.current) setAgent({ request, status: 'done', result })
    } catch (reason) {
      if (run === agentRun.current)
        setAgent({
          request,
          status: 'error',
          error: reason instanceof Error ? reason.message : String(reason),
        })
    }
  }

  const leaveAgent = (): void => {
    agentRun.current += 1
    setAgent(null)
  }

  const agentActive = agent !== null && agent.request === query.trim()
  const { question } = looksLikeQuestion({ query })

  const toggleFilter = (id: FilterId): void =>
    setFilters((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-label='Search email'
      className='fixed inset-0 z-40 flex flex-col bg-background motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150'
    >
      <div
        aria-hidden='true'
        className='h-[max(env(safe-area-inset-top,0px),12px)] shrink-0 bg-background'
      />
      <div className='flex shrink-0 flex-col gap-3 border-b pt-3 pr-[max(env(safe-area-inset-right,0px),0.75rem)] pb-3 pl-[max(env(safe-area-inset-left,0px),0.75rem)]'>
        <form
          role='search'
          className='flex items-center gap-2'
          onSubmit={(event) => {
            event.preventDefault()
            runQuery(query)
          }}
        >
          <label className='flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3.5 focus-within:ring-2 focus-within:ring-ring'>
            {searching ? (
              <Loader2Icon
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground motion-safe:animate-spin'
              />
            ) : (
              <SearchIcon
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground'
              />
            )}
            <input
              ref={inputRef}
              autoFocus
              type='search'
              inputMode='search'
              enterKeyHint='search'
              autoComplete='off'
              autoCorrect='off'
              autoCapitalize='off'
              spellCheck={false}
              maxLength={200}
              aria-label={`Search ${props.accountLabel}`}
              placeholder={`Search ${props.accountLabel}`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className='min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden'
            />
            {query ? (
              <button
                type='button'
                aria-label='Clear search'
                onClick={() => {
                  setQuery('')
                  setDebounced('')
                  inputRef.current?.focus()
                }}
                className='-mr-1.5 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-full bg-muted-foreground/25 text-foreground'
              >
                <XIcon className='size-3.5' />
              </button>
            ) : null}
          </label>
          <button
            type='button'
            onClick={close}
            className='h-11 shrink-0 touch-manipulation px-1 text-sm font-medium text-primary'
          >
            Cancel
          </button>
        </form>
        <div
          role='group'
          aria-label='Search filters'
          className='-mx-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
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
                aria-checked={scope === option.id}
                onClick={() => setScope(option.id)}
                className={cn(
                  'h-8 touch-manipulation rounded-full px-3 text-xs font-medium transition-colors',
                  scope === option.id
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          {FILTERS.map((filter) => {
            const on = filters.includes(filter.id)
            return (
              <button
                key={filter.id}
                type='button'
                aria-pressed={on}
                onClick={() => toggleFilter(filter.id)}
                className={cn(
                  'h-9 shrink-0 touch-manipulation rounded-full border px-3.5 text-xs font-medium transition-colors',
                  on
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-card text-foreground active:bg-muted',
                )}
              >
                {filter.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain'>
        <div className='flex flex-col gap-5 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]'>
          {query.trim() && !agentActive ? (
            <button
              type='button'
              onClick={() => void askAgent(query)}
              className={cn(
                'flex w-full touch-manipulation items-center gap-3 rounded-xl border px-4 text-left transition-colors active:bg-muted',
                question
                  ? 'min-h-16 border-primary/40 bg-primary/10 py-3'
                  : 'min-h-12 bg-card py-2',
              )}
            >
              <span
                aria-hidden='true'
                className='flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary'
              >
                <SparklesIcon className='size-4' />
              </span>
              <span className='flex min-w-0 flex-1 flex-col'>
                <span className='text-sm font-medium'>Ask the agent</span>
                <span className='truncate text-xs text-muted-foreground'>
                  Find “{query.trim()}”
                </span>
              </span>
              <ChevronRight
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground'
              />
            </button>
          ) : null}

          {agentActive && agent ? (
            <AgentAnswerView
              agent={agent}
              accountId={props.accountId}
              contactPhotoEmails={props.contactPhotoEmails}
              onRetry={() => void askAgent(agent.request)}
              onLeave={leaveAgent}
              onRunQuery={(value) => {
                leaveAgent()
                runQuery(value)
              }}
            />
          ) : null}

          {!agentActive && people.length > 0 ? (
            <section aria-label='People' className='flex flex-col gap-2'>
              <h2 className='px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase'>
                People
              </h2>
              <ul
                role='list'
                className='flex flex-col overflow-hidden rounded-xl border bg-card'
              >
                {people.map((person) => {
                  const normalized = person.email.trim().toLowerCase()
                  return (
                    <li key={person.email} className='border-b last:border-b-0'>
                      <button
                        type='button'
                        onClick={() => runQuery(`from:${person.email}`)}
                        className='flex min-h-14 w-full touch-manipulation items-center gap-3 px-4 py-2 text-left active:bg-muted'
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
                            <Highlight text={person.name || person.email} terms={terms} />
                          </span>
                          <span className='truncate text-xs text-muted-foreground'>
                            <Highlight text={person.email} terms={terms} />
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

          {agentActive ? null : !active ? (
            recent.length > 0 ? (
              <section aria-label='Recent searches' className='flex flex-col gap-2'>
                <div className='flex items-center justify-between px-1'>
                  <h2 className='text-xs font-semibold tracking-wide text-muted-foreground uppercase'>
                    Recent
                  </h2>
                  <button
                    type='button'
                    onClick={() => {
                      setRecent([])
                      writeRecent([])
                    }}
                    className='touch-manipulation text-xs font-medium text-primary'
                  >
                    Clear
                  </button>
                </div>
                <ul
                  role='list'
                  className='flex flex-col overflow-hidden rounded-xl border bg-card'
                >
                  {recent.map((item) => (
                    <li key={item} className='flex items-center border-b last:border-b-0'>
                      <button
                        type='button'
                        onClick={() => runQuery(item)}
                        className='flex min-h-12 min-w-0 flex-1 touch-manipulation items-center gap-3 px-4 text-left active:bg-muted'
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
                        onClick={() => {
                          const next = recent.filter((entry) => entry !== item)
                          setRecent(next)
                          writeRecent(next)
                        }}
                        className='flex size-12 shrink-0 touch-manipulation items-center justify-center text-muted-foreground'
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
                  Type a name, subject or any words, or describe the email and ask the
                  agent, like “the lease my landlord sent last spring”.
                </p>
              </div>
            )
          ) : (
            <section aria-label='Search results' className='flex flex-col gap-2'>
              <h2
                aria-live='polite'
                className='px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase'
              >
                {firstPageLoaded
                  ? `${serverThreads.length}${hasMore ? '+' : ''} ${serverThreads.length === 1 ? 'result' : 'results'}`
                  : local.length > 0
                    ? 'In your inbox · searching more…'
                    : 'Searching…'}
              </h2>
              {results.error && !firstPageLoaded ? (
                <ErrorState
                  message={
                    results.error instanceof Error
                      ? results.error.message
                      : String(results.error)
                  }
                  onRetry={() => void results.mutate()}
                />
              ) : shown.length === 0 ? (
                firstPageLoaded ? (
                  <div className='flex flex-col items-center gap-3 px-6 pt-8 text-center'>
                    <p className='text-sm text-pretty text-muted-foreground'>
                      No results
                      {trimmed ? (
                        <>
                          {' '}
                          for{' '}
                          <span className='font-medium text-foreground'>“{trimmed}”</span>
                        </>
                      ) : null}
                      {scope === 'inbox' ? ' in your inbox.' : '.'}
                    </p>
                    {scope === 'inbox' ? (
                      <button
                        type='button'
                        onClick={() => setScope('all')}
                        className='h-9 touch-manipulation rounded-full border bg-card px-4 text-xs font-medium'
                      >
                        Search all mail
                      </button>
                    ) : filters.length > 0 ? (
                      <button
                        type='button'
                        onClick={() => setFilters([])}
                        className='h-9 touch-manipulation rounded-full border bg-card px-4 text-xs font-medium'
                      >
                        Clear filters
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <PhoneEmailInboxSkeleton />
                )
              ) : (
                <ul
                  role='list'
                  aria-label='Search results'
                  className={cn(
                    'flex flex-col gap-2 transition-opacity',
                    !firstPageLoaded && 'opacity-80',
                  )}
                >
                  {shown.map((thread) => (
                    <SearchResultRow
                      key={thread.id}
                      accountId={props.accountId}
                      thread={thread}
                      terms={terms}
                      contactPhotoEmails={props.contactPhotoEmails}
                      onOpen={() => remember(query)}
                    />
                  ))}
                </ul>
              )}
              {firstPageLoaded && hasMore ? (
                <button
                  type='button'
                  disabled={loadingMore}
                  onClick={() => void results.setSize(results.size + 1)}
                  className='flex h-11 touch-manipulation items-center justify-center gap-2 rounded-xl border bg-card text-sm font-medium active:bg-muted disabled:opacity-60'
                >
                  {loadingMore ? (
                    <Loader2Icon
                      aria-hidden='true'
                      className='size-4 motion-safe:animate-spin'
                    />
                  ) : null}
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              ) : null}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
