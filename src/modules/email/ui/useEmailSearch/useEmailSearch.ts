import { useEffect, useMemo, useRef, useState } from 'react'
import useSWRInfinite from 'swr/infinite'

import type {
  EmailContactSearch,
  EmailThreadSummary,
} from '../../../../schemas/email.schema'
import {
  emailKey,
  errorMessage,
  fetchEmail,
  useEmailResource,
  useEmailShell,
} from '../emailData/emailData'
import {
  emailContactsPath,
  emailThreadsPath,
  formatSenderName,
  searchEmailWithAgent,
  type EmailThreadsResponse,
} from '../utils/emailApi/emailApi'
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
  type EmailSearchScope,
  type EmailSearchStorage,
  type FilterId,
} from '../utils/emailSearchState/emailSearchState'

const addressOf = (from: string): { email: string; name: string } => {
  const match = /<([^>]+)>/.exec(from)
  const email = (match?.[1] ?? from).trim()
  return { email, name: formatSenderName({ from }).name }
}

/** Gmail's results for a search, page by page; null searches nothing. */
function useSearchResults(props: {
  accountId: string
  scope: EmailSearchScope
  query: string | null
}) {
  const { scope: shellScope } = useEmailShell()
  return useSWRInfinite<EmailThreadsResponse>(
    (index, previous: EmailThreadsResponse | null) => {
      if (props.query === null) return null
      if (index > 0 && !previous?.nextPageToken) return null
      return emailKey(
        shellScope,
        emailThreadsPath({
          accountId: props.accountId,
          folder: props.scope,
          query: props.query,
          ...(index > 0 && previous?.nextPageToken
            ? { pageToken: previous.nextPageToken }
            : {}),
        }),
      )
    },
    fetchEmail<EmailThreadsResponse>,
    { revalidateFirstPage: false, revalidateOnFocus: false },
  )
}

/** Up to four people matching the search, from loaded threads and then contacts. */
function useSearchPeople(props: {
  accountId: string
  query: string
  loadedThreads: EmailThreadSummary[]
}) {
  const peopleQuery = props.query.trim()
  const peopleEnabled =
    peopleQuery.length >= 2 && !/[:"]/.test(peopleQuery) && peopleQuery.length < 100
  const contacts = useEmailResource<EmailContactSearch>({
    path: peopleEnabled
      ? emailContactsPath({ accountId: props.accountId, query: peopleQuery })
      : null,
    config: { revalidateOnFocus: false, shouldRetryOnError: false },
  })

  const people = useMemo(() => {
    if (!peopleEnabled) return []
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
  }, [peopleEnabled, peopleQuery, props.loadedThreads, contacts.data])
  return { people }
}

/**
 * The email agent's answer to a search. A run that a newer one replaced, or
 * that finishes after the search closed, is dropped.
 */
function useSearchAgent(props: {
  accountId: string
  initial: ReturnType<typeof readStoredEmailSearch>['agent']
  remember: (value: string) => void
}) {
  const [agent, setAgent] = useState<AgentState | null>(() =>
    props.initial ? { status: 'done', ...props.initial } : null,
  )
  const agentRun = useRef(0)

  useEffect(
    () => () => {
      agentRun.current += 1
    },
    [],
  )

  const askAgent = async (value: string): Promise<void> => {
    const request = value.trim()
    if (!request) return
    const run = ++agentRun.current
    props.remember(request)
    setAgent({ request, status: 'running' })
    try {
      const result = await searchEmailWithAgent({ accountId: props.accountId, request })
      if (run === agentRun.current) setAgent({ request, status: 'done', result })
    } catch (reason) {
      if (run === agentRun.current)
        setAgent({ request, status: 'error', error: errorMessage(reason) })
    }
  }

  const leaveAgent = (): void => {
    agentRun.current += 1
    setAgent(null)
  }

  return { agent, askAgent, leaveAgent }
}

/**
 * Email search, the same in every shell: Gmail search with instant hits among
 * loaded threads, people suggestions, filters, where to search, recent
 * searches and the email agent. The open search survives leaving for a thread.
 */
export function useEmailSearch(props: {
  accountId: string
  loadedThreads: EmailThreadSummary[]
  storage: EmailSearchStorage
}) {
  const [initial] = useState(() => readStoredEmailSearch({ storage: props.storage }))
  const [query, setQuery] = useState(initial.query)
  const [debounced, setDebounced] = useState(initial.query)
  const [filters, setFilters] = useState<FilterId[]>(initial.filters)
  const [scope, setScope] = useState<EmailSearchScope>(initial.scope)
  const [recent, setRecent] = useState<string[]>(() => readRecent(props.storage))

  useEffect(() => {
    if (query === debounced) return
    const timer = window.setTimeout(() => setDebounced(query), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query, debounced])

  const trimmed = debounced.trim()
  const gmailQuery = [
    trimmed,
    ...filters.map((id) => FILTERS.find((filter) => filter.id === id)!.operator),
  ]
    .filter(Boolean)
    .join(' ')
  const active = gmailQuery.length > 0
  const { terms } = searchTerms({ query: trimmed })

  const results = useSearchResults({
    accountId: props.accountId,
    scope,
    query: active ? gmailQuery : null,
  })
  const { people } = useSearchPeople({
    accountId: props.accountId,
    query,
    loadedThreads: props.loadedThreads,
  })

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
  const hasMore = Boolean(pages.at(-1)?.nextPageToken)

  const remember = (value: string): void => {
    const text = value.trim()
    if (!text) return
    const next = [
      text,
      ...recent.filter((item) => item.toLowerCase() !== text.toLowerCase()),
    ].slice(0, RECENT_LIMIT)
    setRecent(next)
    writeRecent(props.storage, next)
  }

  const { agent, askAgent, leaveAgent } = useSearchAgent({
    accountId: props.accountId,
    initial: initial.agent,
    remember,
  })

  useEffect(() => {
    saveStoredSearch(props.storage, {
      open: true,
      query,
      filters,
      scope,
      ...(agent?.status === 'done'
        ? { agent: { request: agent.request, result: agent.result } }
        : {}),
    })
  }, [query, filters, scope, agent, props.storage])

  const runQuery = (value: string): void => {
    setQuery(value)
    setDebounced(value)
    remember(value)
  }

  const setRecentList = (next: string[]): void => {
    setRecent(next)
    writeRecent(props.storage, next)
  }

  return {
    query,
    setQuery,
    trimmed,
    terms,
    filters,
    toggleFilter: (id: FilterId) =>
      setFilters((current) =>
        current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
      ),
    clearFilters: () => setFilters([]),
    scope,
    setScope,
    /** Whether there is anything to search for (words or filters). */
    active,
    searching,
    results,
    resultsError: results.error ? errorMessage(results.error) : null,
    firstPageLoaded,
    serverThreads,
    local,
    shown: firstPageLoaded ? serverThreads : local,
    hasMore,
    loadingMore: results.isValidating && results.size > pages.length,
    loadMore: () => void results.setSize(results.size + 1),
    people,
    recent,
    removeRecent: (item: string) =>
      setRecentList(recent.filter((entry) => entry !== item)),
    clearRecent: () => setRecentList([]),
    remember,
    runQuery,
    clear: () => {
      setQuery('')
      setDebounced('')
    },
    agent,
    agentActive: agent !== null && agent.request === query.trim(),
    question: looksLikeQuestion({ query }).question,
    askAgent,
    leaveAgent,
    /** Forgets the open search, for when the person closes it. */
    forget: () => saveStoredSearch(props.storage, emptySearch),
  }
}

export type EmailSearch = ReturnType<typeof useEmailSearch>
