import { projectStorageKey } from '../../project/projectStorage/projectStorage'

/** The header settings control. */
export function agentCenterSettingsLink(): { href: string; target?: '_blank' } {
  return { href: withAgentCenterParams('#/agent-center/settings/general') }
}

const queryFor = (hash: string): string => {
  const index = hash.indexOf('?')
  return index === -1 ? '' : hash.slice(index + 1)
}

export function readAgentFeatureParam(): string | null {
  if (typeof window === 'undefined') return null
  const value = new URLSearchParams(queryFor(window.location.hash)).get('agentFeature')
  return value?.trim() || null
}

export function readAgentChatParam(): string | null {
  if (typeof window === 'undefined') return null
  const value = new URLSearchParams(queryFor(window.location.hash)).get('agent')
  return value?.trim() || null
}

export function readAgentConversationParam(): string | null {
  if (typeof window === 'undefined') return null
  const value = new URLSearchParams(queryFor(window.location.hash)).get('conversation')
  return value?.trim() || null
}

const storedConversationKey = 'ac:agent-selected-conversation'

/** The hash params that say which chat is open. */
const chatParams = ['agentFeature', 'agent', 'conversation']
const lastChatKey = 'ac:last-agent-chat'

/** Remembers the open chat per project, so a reopened window shows it again. */
function rememberAgentChat(props: { search: URLSearchParams }): void {
  try {
    const chat = new URLSearchParams()
    for (const name of chatParams) {
      const value = props.search.get(name)
      if (value) chat.set(name, value)
    }
    const key = projectStorageKey({ key: lastChatKey })
    if (chat.size) window.localStorage.setItem(key, chat.toString())
    else window.localStorage.removeItem(key)
  } catch {
    /* The chat stays open for this window only. */
  }
}

/**
 * Puts the project's last open chat back into the hash when a window opens
 * without one. Call it once, after the project storage scope is set.
 */
export function restoreLastAgentChat(): void {
  if (typeof window === 'undefined') return
  const hash = window.location.hash || '#/'
  const [path] = hash.split('?')
  const search = new URLSearchParams(queryFor(hash))
  if (chatParams.some((name) => search.has(name))) return
  let saved: string | null
  try {
    saved = window.localStorage.getItem(projectStorageKey({ key: lastChatKey }))
  } catch {
    return
  }
  if (!saved) return
  for (const [name, value] of new URLSearchParams(saved))
    if (chatParams.includes(name)) search.set(name, value)
  if (!search.size) return
  window.history.replaceState(null, '', `${path}?${search.toString()}`)
}

/**
 * Whether a hash change left the open conversation: the same page, with its
 * `conversation` param gone. That is what the browser's back gesture does after
 * a conversation was opened, so it closes the chat instead of letting the
 * session's stored selection keep it open.
 */
export function leftConversation(props: { oldURL: string; newURL: string }): boolean {
  const hashOf = (url: string): string => {
    const index = url.indexOf('#')
    return index === -1 ? '#/' : url.slice(index)
  }
  const before = hashOf(props.oldURL)
  const after = hashOf(props.newURL)
  const pathOf = (hash: string): string => hash.split('?')[0] || '#/'
  return (
    Boolean(new URLSearchParams(queryFor(before)).get('conversation')?.trim()) &&
    !new URLSearchParams(queryFor(after)).get('conversation')?.trim() &&
    pathOf(before) === pathOf(after)
  )
}

export function readStoredAgentConversation(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage.getItem(storedConversationKey)?.trim() || null
  } catch {
    return null
  }
}

export function writeStoredAgentConversation(props: {
  conversationId: string | null
}): void {
  if (typeof window === 'undefined') return
  try {
    if (props.conversationId)
      window.sessionStorage.setItem(storedConversationKey, props.conversationId)
    else window.sessionStorage.removeItem(storedConversationKey)
  } catch {
    /* Selection still lives in memory. */
  }
}

/**
 * Opens a chat address as a new history entry, tagged with the address it was
 * opened from, so leaving it can go back instead of stacking another entry.
 */
function pushChatHash(next: string): void {
  const from = window.location.hash || '#/'
  window.location.hash = next
  window.history.replaceState({ acChatFrom: from }, '', window.location.hash)
}

const chatOpenedFrom = (): string | null => {
  const state: unknown = window.history.state
  if (!state || typeof state !== 'object' || !('acChatFrom' in state)) return null
  return typeof state.acChatFrom === 'string' ? state.acChatFrom : null
}

/**
 * Leaves a chat view for `next`. When the current entry was opened from exactly
 * that address, it goes back in history, so the browser's back gesture never
 * returns to a chat that was closed. Otherwise (a reload, a shared link) it
 * replaces the entry and announces the change.
 */
function leaveChatHash(next: string): void {
  const current = window.location.hash || '#/'
  if (current === next) return
  if (chatOpenedFrom() === next) {
    window.history.back()
    return
  }
  const oldURL = window.location.href
  window.history.replaceState(null, '', next)
  window.dispatchEvent(
    new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }),
  )
}

function leaveChatParams(props: { drop: string[] }): void {
  if (typeof window === 'undefined') return
  const hash = window.location.hash || '#/'
  const [path] = hash.split('?')
  const search = new URLSearchParams(queryFor(hash))
  for (const name of props.drop) search.delete(name)
  rememberAgentChat({ search })
  leaveChatHash(`${path}${search.size ? `?${search.toString()}` : ''}`)
}

/** Closes the rail's open conversation, back to the address it was opened from. */
export const closeAgentConversation = (): void =>
  leaveChatParams({ drop: ['conversation'] })

/** Closes the open feature agent, back to the feature's agent list. */
export const closeAgentChat = (): void => leaveChatParams({ drop: ['agent'] })

/** Closes the open feature, back to the conversation list. */
export const closeAgentFeature = (): void =>
  leaveChatParams({ drop: ['agentFeature', 'agent'] })

export function writeAgentConversationParam(
  params: { conversationId: string | null },
  options: { replace?: boolean } = {},
): void {
  if (typeof window === 'undefined') return
  const hash = window.location.hash || '#/'
  const [path] = hash.split('?')
  const search = new URLSearchParams(queryFor(hash))
  if (params.conversationId) search.set('conversation', params.conversationId)
  else search.delete('conversation')
  rememberAgentChat({ search })
  const next = `${path}${search.size ? `?${search.toString()}` : ''}`
  if (window.location.hash === next) return
  if (options.replace) window.history.replaceState(null, '', next)
  else pushChatHash(next)
}

export function writeAgentCenterParams(
  params: { featureId?: string | null; agentId?: string | null },
  options: { replace?: boolean } = {},
): void {
  if (typeof window === 'undefined') return
  const hash = window.location.hash || '#/'
  const [path] = hash.split('?')
  const search = new URLSearchParams(queryFor(hash))
  if (params.featureId !== undefined) {
    if (params.featureId) search.set('agentFeature', params.featureId)
    else search.delete('agentFeature')
  }
  if (params.agentId !== undefined) {
    if (params.agentId) search.set('agent', params.agentId)
    else search.delete('agent')
  }
  if (params.featureId === null) search.delete('agent')
  rememberAgentChat({ search })
  const next = `${path}${search.size ? `?${search.toString()}` : ''}`
  if (window.location.hash === next) return
  if (options.replace) window.history.replaceState(null, '', next)
  else pushChatHash(next)
}

/**
 * Email and Personal Assistant addresses use `conversation` for their own open
 * chat, so the project rail's selection is never copied onto them: closing that
 * chat is a navigation without the parameter.
 */
const ownsConversationParam = (path: string): boolean =>
  /^#\/(email|personal-assistant)(\/|$)/.test(path)

export function withAgentCenterParams(to: string): string {
  const featureId = readAgentFeatureParam()
  const agentId = readAgentChatParam()
  const conversationId = ownsConversationParam(to.split('?')[0] ?? '')
    ? null
    : readAgentConversationParam()
  if (!featureId && !agentId && !conversationId) return to
  const [path] = to.split('?')
  const search = new URLSearchParams(queryFor(to))
  if (featureId && !search.has('agentFeature')) search.set('agentFeature', featureId)
  if (agentId && !search.has('agent')) search.set('agent', agentId)
  if (conversationId && !search.has('conversation'))
    search.set('conversation', conversationId)
  return `${path}${search.size ? `?${search.toString()}` : ''}`
}

export type FeatureListFilters = { search: string; status: string; approval: string }

/** The features list filters that belong in the URL so a view can be shared or reloaded. */
export function readFeatureListFilters(): FeatureListFilters {
  if (typeof window === 'undefined') return { search: '', status: 'all', approval: 'all' }
  const params = new URLSearchParams(queryFor(window.location.hash))
  return {
    search: params.get('q') ?? '',
    status: params.get('status')?.trim() || 'all',
    approval: params.get('approval')?.trim() || 'all',
  }
}

export function writeFeatureListFilters(props: {
  filters: FeatureListFilters
  replace?: boolean
}): void {
  if (typeof window === 'undefined') return
  const hash = window.location.hash || '#/features'
  const [path] = hash.split('?')
  const params = new URLSearchParams(queryFor(hash))
  if (props.filters.search.trim()) params.set('q', props.filters.search)
  else params.delete('q')
  if (props.filters.status !== 'all') params.set('status', props.filters.status)
  else params.delete('status')
  if (props.filters.approval !== 'all') params.set('approval', props.filters.approval)
  else params.delete('approval')
  const next = `${path}${params.size ? `?${params.toString()}` : ''}`
  if (window.location.hash === next) return
  if (props.replace) window.history.replaceState(null, '', next)
  else window.location.hash = next
}
