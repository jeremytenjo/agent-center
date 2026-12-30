import { startTransition, useCallback, useEffect, useRef, useState } from 'react'

import { withAgentCenterParams } from '../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'

export type FeatureTab =
  | 'summary'
  | 'flow'
  | 'architecture'
  | 'tasks'
  | 'rubrics'
  | 'evals'
  | 'decisions'
  | 'implement'

export const FEATURE_TABS: { id: FeatureTab; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'flow', label: 'Flow' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'rubrics', label: 'Rubrics' },
  { id: 'evals', label: 'Evals' },
  { id: 'decisions', label: 'Decisions' },
  { id: 'implement', label: 'Review' },
]

export type AppSettingsTab =
  | 'ai-providers'
  | 'agent-types'
  | 'content-studio'
  | 'permissions'
  | 'project-wheel'
  | 'phone-access'
  | 'email'
  | 'debug'
export type { DebugSection } from '../../../schemas/debug.schema'
import { debugSectionSchema, type DebugSection } from '../../../schemas/debug.schema'
export type ContentStudioSection =
  | 'social-accounts'
  | 'portfolio'
  | 'scheduling'
  | 'writing-style'
  | 'video-style'

export type PersonalAssistantTab = 'jobs'

export type ProjectPanelId =
  | 'browser'
  | 'source-control'
  | 'files'
  | 'terminal'
  | 'npm-scripts'
  | 'analytics'
  | 'handoffs'
  | 'scheduled'
  | 'content-studio'

const PROJECT_PANEL_IDS = new Set<string>([
  'browser',
  'source-control',
  'files',
  'terminal',
  'npm-scripts',
  'analytics',
  'handoffs',
  'scheduled',
  'content-studio',
])

export type Route =
  | { name: 'projects' }
  | { name: 'email'; accountId?: string; threadId?: string; conversationId?: string }
  | { name: 'browser' }
  | {
      name: 'personal-assistant'
      tab: PersonalAssistantTab
      conversationId?: string
    }
  | { name: 'app-settings'; tab: 'ai-providers' }
  | { name: 'app-settings'; tab: 'agent-types'; typeId?: string }
  | { name: 'app-settings'; tab: 'content-studio'; section: ContentStudioSection }
  | { name: 'app-settings'; tab: 'permissions' }
  | { name: 'app-settings'; tab: 'project-wheel' }
  | { name: 'app-settings'; tab: 'phone-access' }
  | { name: 'app-settings'; tab: 'email' }
  | { name: 'app-settings'; tab: 'debug'; section: DebugSection }
  | { name: 'home' }
  | { name: 'workspace'; studioScope?: 'active' }
  | { name: 'features' }
  | { name: 'hq' }
  | { name: 'project-panel'; panel: ProjectPanelId }
  | {
      name: 'agent-settings'
      tab: 'general' | 'browser' | 'config' | 'shortcuts' | 'danger'
    }
  | { name: 'agent-types'; typeId?: string }
  | {
      name: 'feature'
      featureId: string
      tab: FeatureTab
      taskFilter?: 'ready' | 'blocked'
      taskId?: string
    }
  | { name: 'feature-history'; featureId: string; from?: FeatureTab }

/** An agent type id from a route segment, when it is a valid id. */
const agentTypeSegment = (segment: string | undefined): { typeId?: string } => {
  const id = segment ? decodeURIComponent(segment) : ''
  return /^[a-z0-9-]{1,64}$/.test(id) ? { typeId: id } : {}
}

export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  const clean = path
  const segments = clean.split('/').filter(Boolean)
  if (segments.length === 0) return { name: 'home' }
  if (segments[0] === 'workspace') {
    const studio = new URLSearchParams(query).get('studio')
    // The app-level studio (`studio=global`) was removed; its links open the
    // project's Content Studio.
    return {
      name: 'workspace',
      ...(studio === 'active' || studio === 'global' ? { studioScope: 'active' } : {}),
    }
  }
  if (segments[0] === 'projects') return { name: 'projects' }
  if (segments[0] === 'hq') return { name: 'hq' }
  if (segments[0] === 'panel' && segments[1] && PROJECT_PANEL_IDS.has(segments[1]))
    return { name: 'project-panel', panel: segments[1] as ProjectPanelId }
  if (segments[0] === 'browser') return { name: 'browser' }
  if (segments[0] === 'email') {
    const accountId = segments[1] ? decodeURIComponent(segments[1]) : undefined
    const params = new URLSearchParams(query)
    const threadId = params.get('thread') ?? undefined
    const conversationId = params.get('conversation') ?? undefined
    return {
      name: 'email',
      ...(accountId ? { accountId } : {}),
      ...(threadId ? { threadId } : {}),
      ...(conversationId ? { conversationId } : {}),
    }
  }
  if (segments[0] === 'personal-assistant') {
    if (segments[1] === 'connections') return { name: 'email' }
    const conversationId = new URLSearchParams(query).get('conversation') ?? undefined
    return {
      name: 'personal-assistant',
      tab: 'jobs',
      ...(conversationId ? { conversationId } : {}),
    }
  }
  if (segments[0] === 'content-studio')
    return { name: 'workspace', studioScope: 'active' }
  if (segments[0] === 'settings') {
    if (segments[1] === 'email') return { name: 'app-settings', tab: 'email' }
    return segments[1] === 'debug'
      ? {
          name: 'app-settings',
          tab: 'debug',
          section: debugSectionSchema.safeParse(segments[2]).data ?? 'overview',
        }
      : segments[1] === 'content-studio'
        ? {
            name: 'app-settings',
            tab: 'content-studio',
            section:
              segments[2] === 'writing-style' ||
              segments[2] === 'video-style' ||
              segments[2] === 'portfolio' ||
              segments[2] === 'scheduling'
                ? segments[2]
                : 'social-accounts',
          }
        : segments[1] === 'agent-types'
          ? { name: 'app-settings', tab: 'agent-types', ...agentTypeSegment(segments[2]) }
          : segments[1] === 'permissions' || segments[1] === 'computer-use'
            ? { name: 'app-settings', tab: 'permissions' }
            : segments[1] === 'project-wheel'
              ? { name: 'app-settings', tab: 'project-wheel' }
              : segments[1] === 'phone-access'
                ? { name: 'app-settings', tab: 'phone-access' }
                : { name: 'app-settings', tab: 'ai-providers' }
  }
  if (segments[0] === 'agent-center') {
    if (segments[1] === 'agent-types')
      return { name: 'agent-types', ...agentTypeSegment(segments[2]) }
    if (segments[1] === 'settings') {
      return {
        name: 'agent-settings',
        tab:
          segments[2] === 'browser'
            ? 'browser'
            : segments[2] === 'shortcuts'
              ? 'shortcuts'
              : segments[2] === 'danger'
                ? 'danger'
                : segments[2] === 'config'
                  ? 'config'
                  : 'general',
      }
    }
    return { name: 'features' }
  }
  if (segments[0] === 'agents') {
    if (segments[1] === 'settings') {
      return {
        name: 'agent-settings',
        tab:
          segments[2] === 'browser'
            ? 'browser'
            : segments[2] === 'shortcuts'
              ? 'shortcuts'
              : segments[2] === 'danger'
                ? 'danger'
                : segments[2] === 'config'
                  ? 'config'
                  : 'general',
      }
    }
    return { name: 'agent-settings', tab: 'general' }
  }
  if (segments[0] === 'features' && segments[1] && segments[2] === 'history') {
    const params = new URLSearchParams(query)
    const from = params.get('from')
    return {
      name: 'feature-history',
      featureId: segments[1],
      ...(FEATURE_TABS.some((candidate) => candidate.id === from)
        ? { from: from as FeatureTab }
        : {}),
    }
  }
  if (segments[0] === 'features' && segments[1]) {
    const tab = FEATURE_TABS.some((candidate) => candidate.id === segments[2])
      ? (segments[2] as FeatureTab)
      : 'summary'
    const params = new URLSearchParams(query)
    const filter = params.get('status')
    const taskId = params.get('task')
    return {
      name: 'feature',
      featureId: segments[1],
      tab,
      ...(tab === 'tasks' && (filter === 'ready' || filter === 'blocked')
        ? { taskFilter: filter }
        : {}),
      ...((tab === 'tasks' || tab === 'implement') && taskId ? { taskId } : {}),
    }
  }
  if (segments[0] === 'features') return { name: 'features' }
  return { name: 'home' }
}

export function useHashRoute(): {
  route: Route
  navigate: (props: { to: string }) => void
} {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))
  const parseRef = useRef(parseHash)

  useEffect(() => {
    if (parseRef.current === parseHash) return
    parseRef.current = parseHash
    startTransition(() => setRoute(parseHash(window.location.hash)))
  }, [parseHash])

  useEffect(() => {
    const onChange = (): void =>
      startTransition(() => setRoute(parseRef.current(window.location.hash)))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  const navigate = useCallback((props: { to: string }) => {
    const to = withAgentCenterParams(props.to)
    if (window.location.hash === to) return
    window.location.hash = to
  }, [])

  return { route, navigate }
}

export type GlobalRoute = Extract<
  Route,
  { name: 'projects' | 'email' | 'browser' | 'personal-assistant' | 'app-settings' }
>
export function isGlobalRoute(route: Route): route is GlobalRoute {
  return (
    route.name === 'projects' ||
    route.name === 'email' ||
    route.name === 'browser' ||
    route.name === 'personal-assistant' ||
    route.name === 'app-settings'
  )
}
