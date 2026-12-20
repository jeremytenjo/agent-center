import {
  emailAgentSearchResultSchema,
  type EmailAgentSearchResult,
  type EmailThreadSummary,
} from '../../../../../schemas/email.schema'

/** Where one shell keeps its open search (session) and recent searches (local). */
export type EmailSearchStorage = { state: string; recent: string }

export const PHONE_EMAIL_SEARCH_STORAGE: EmailSearchStorage = {
  state: 'phone-email-search',
  recent: 'phone-email-recent-searches',
}

export const DESKTOP_EMAIL_SEARCH_STORAGE: EmailSearchStorage = {
  state: 'agent-center.email-search',
  recent: 'agent-center.email-recent-searches',
}

export const RECENT_LIMIT = 8
export const DEBOUNCE_MS = 250

export type EmailSearchScope = 'all' | 'inbox'

export const FILTERS = [
  { id: 'unread', label: 'Unread', operator: 'is:unread' },
  { id: 'starred', label: 'Starred', operator: 'is:starred' },
  { id: 'attachment', label: 'Attachments', operator: 'has:attachment' },
  { id: 'important', label: 'Important', operator: 'is:important' },
  { id: 'week', label: 'Past week', operator: 'newer_than:7d' },
] as const

export type FilterId = (typeof FILTERS)[number]['id']

export type AgentAnswer = { request: string; result: EmailAgentSearchResult }

export type StoredSearch = {
  open: boolean
  query: string
  filters: FilterId[]
  scope: EmailSearchScope
  /** The agent's last answer, kept so returning from a thread shows it again. */
  agent?: AgentAnswer
}

export type AgentState =
  | { request: string; status: 'running' }
  | { request: string; status: 'error'; error: string }
  | ({ status: 'done' } & AgentAnswer)

export const emptySearch: StoredSearch = {
  open: false,
  query: '',
  filters: [],
  scope: 'all',
}

/** A request worded like a sentence, where asking the agent beats keyword search. */
export function looksLikeQuestion(props: { query: string }): { question: boolean } {
  const text = props.query.trim()
  if (!text || /(?:^|\s)-?[a-z_]+:/i.test(text)) return { question: false }
  return { question: text.split(/\s+/).length >= 4 || text.endsWith('?') }
}

/** The search the person left open, so returning from a thread lands back on its results. */
export function readStoredEmailSearch(props: {
  storage: EmailSearchStorage
}): StoredSearch {
  try {
    const raw = sessionStorage.getItem(props.storage.state)
    if (!raw) return emptySearch
    const parsed = JSON.parse(raw) as Partial<StoredSearch>
    const known = new Set<string>(FILTERS.map((item) => item.id))
    return {
      open: parsed.open === true,
      query: typeof parsed.query === 'string' ? parsed.query.slice(0, 200) : '',
      filters: Array.isArray(parsed.filters)
        ? (parsed.filters.filter((id) => known.has(id)) as FilterId[])
        : [],
      scope: parsed.scope === 'inbox' ? 'inbox' : 'all',
      ...readStoredAgent(parsed.agent),
    }
  } catch {
    return emptySearch
  }
}

const readStoredAgent = (value: unknown): { agent?: AgentAnswer } => {
  if (!value || typeof value !== 'object') return {}
  const { request, result } = value as { request?: unknown; result?: unknown }
  const parsed = emailAgentSearchResultSchema.safeParse(result)
  return typeof request === 'string' && parsed.success
    ? { agent: { request: request.slice(0, 500), result: parsed.data } }
    : {}
}

export const saveStoredSearch = (
  storage: EmailSearchStorage,
  state: StoredSearch,
): void => {
  try {
    if (!state.open) sessionStorage.removeItem(storage.state)
    else sessionStorage.setItem(storage.state, JSON.stringify(state))
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}

export const readRecent = (storage: EmailSearchStorage): string[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(storage.recent) ?? '[]') as unknown
    return Array.isArray(parsed)
      ? parsed
          .filter((item): item is string => typeof item === 'string')
          .slice(0, RECENT_LIMIT)
      : []
  } catch {
    return []
  }
}

export const writeRecent = (storage: EmailSearchStorage, items: string[]): void => {
  try {
    if (items.length === 0) localStorage.removeItem(storage.recent)
    else localStorage.setItem(storage.recent, JSON.stringify(items))
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}

/** Plain words of a query, without Gmail operators, for highlighting and local matching. */
export function searchTerms(props: { query: string }): { terms: string[] } {
  const tokens = props.query.match(/"[^"]+"|\S+/g) ?? []
  const terms = tokens
    .filter((token) => !token.startsWith('-') && !/^[a-z_]+:/i.test(token))
    .map((token) => token.replace(/^"|"$/g, '').trim().toLowerCase())
    .filter((token) => token.length > 0)
  return { terms: [...new Set(terms)] }
}

/** Operators from a query that a loaded thread summary can answer locally. */
const operatorValues = (query: string, name: string): string[] =>
  [...query.matchAll(new RegExp(`(?:^|\\s)${name}:("[^"]+"|\\S+)`, 'gi'))].map((match) =>
    match[1]!.replace(/^"|"$/g, '').toLowerCase(),
  )

/** Instant matches among threads already on the phone, shown while Gmail answers. */
export function matchLoadedThreads(props: {
  threads: EmailThreadSummary[]
  query: string
  filters: FilterId[]
}): { threads: EmailThreadSummary[] } {
  const { terms } = searchTerms({ query: props.query })
  const from = operatorValues(props.query, 'from')
  const subject = operatorValues(props.query, 'subject')
  const unsupported = (props.query.match(/(?:^|\s)-?[a-z_]+:/gi) ?? []).some(
    (token) => !/^\s*(from|subject):$/i.test(token),
  )
  const localFilters = props.filters.filter((id) => id === 'unread' || id === 'starred')
  if (unsupported || localFilters.length !== props.filters.length) return { threads: [] }
  if (
    terms.length === 0 &&
    from.length === 0 &&
    subject.length === 0 &&
    localFilters.length === 0
  )
    return { threads: [] }
  return {
    threads: props.threads.filter((thread) => {
      if (localFilters.includes('unread') && !thread.unread) return false
      if (localFilters.includes('starred') && !thread.starred) return false
      const sender = thread.from.toLowerCase()
      const subjectText = thread.subject.toLowerCase()
      if (from.some((value) => !sender.includes(value))) return false
      if (subject.some((value) => !subjectText.includes(value))) return false
      const haystack = `${sender} ${subjectText} ${thread.snippet.toLowerCase()}`
      return terms.every((term) => haystack.includes(term))
    }),
  }
}
