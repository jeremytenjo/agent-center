// Embedded in another app, the Agent Center view must not rewrite that app's
// hash. Selection lives in React state and the standalone app owns deep links.
let embedBase = ''

export function configureEmbeddedApp(options: { standaloneUrl: string }): void {
  embedBase = options.standaloneUrl.replace(/\/+$/, '')
}

export const isEmbedded = (): boolean => Boolean(embedBase)

/**
 * The header settings control. Embedded, settings live in the standalone app,
 * so open its home in a new tab instead of navigating the host page.
 */
export function agentCenterSettingsLink(): { href: string; target?: '_blank' } {
  if (isEmbedded()) return { href: `${embedBase}#/agent-center`, target: '_blank' }
  return { href: withAgentCenterParams('#/agent-center/settings/general') }
}

/** Absolute link into the standalone app, for pages the embed cannot show. */
export function standaloneAppUrl(path: string): string {
  const hash = path.startsWith('#') ? path : `#${path.startsWith('/') ? '' : '/'}${path}`
  return `${embedBase}${hash}`
}

const queryFor = (hash: string): string => {
  const index = hash.indexOf('?')
  return index === -1 ? '' : hash.slice(index + 1)
}

export function readAgentFeatureParam(): string | null {
  if (isEmbedded() || typeof window === 'undefined') return null
  const value = new URLSearchParams(queryFor(window.location.hash)).get('agentFeature')
  return value?.trim() || null
}

export function readAgentChatParam(): string | null {
  if (isEmbedded() || typeof window === 'undefined') return null
  const value = new URLSearchParams(queryFor(window.location.hash)).get('agent')
  return value?.trim() || null
}

export function readAgentConversationParam(): string | null {
  if (isEmbedded() || typeof window === 'undefined') return null
  const value = new URLSearchParams(queryFor(window.location.hash)).get('conversation')
  return value?.trim() || null
}

const storedConversationKey = 'ac:agent-selected-conversation'

export function readStoredAgentConversation(): string | null {
  if (isEmbedded() || typeof window === 'undefined') return null
  try {
    return window.sessionStorage.getItem(storedConversationKey)?.trim() || null
  } catch {
    return null
  }
}

export function writeStoredAgentConversation(props: {
  conversationId: string | null
}): void {
  if (isEmbedded() || typeof window === 'undefined') return
  try {
    if (props.conversationId)
      window.sessionStorage.setItem(storedConversationKey, props.conversationId)
    else window.sessionStorage.removeItem(storedConversationKey)
  } catch {
    /* Selection still lives in memory. */
  }
}

export function writeAgentConversationParam(
  params: { conversationId: string | null },
  options: { replace?: boolean } = {},
): void {
  if (isEmbedded() || typeof window === 'undefined') return
  const hash = window.location.hash || '#/'
  const [path] = hash.split('?')
  const search = new URLSearchParams(queryFor(hash))
  if (params.conversationId) search.set('conversation', params.conversationId)
  else search.delete('conversation')
  const next = `${path}${search.size ? `?${search.toString()}` : ''}`
  if (window.location.hash === next) return
  if (options.replace) window.history.replaceState(null, '', next)
  else window.location.hash = next
}

export function writeAgentCenterParams(
  params: { featureId?: string | null; agentId?: string | null },
  options: { replace?: boolean } = {},
): void {
  if (isEmbedded() || typeof window === 'undefined') return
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
  const next = `${path}${search.size ? `?${search.toString()}` : ''}`
  if (window.location.hash === next) return
  if (options.replace) window.history.replaceState(null, '', next)
  else window.location.hash = next
}

export function withAgentCenterParams(to: string): string {
  if (isEmbedded()) return standaloneAppUrl(to)
  const featureId = readAgentFeatureParam()
  const agentId = readAgentChatParam()
  const conversationId = readAgentConversationParam()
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
