import { useEffect, useState } from 'react'

export type ProjectTab = 'conversations' | 'features' | 'hq'
export type PersonalTab = 'conversations' | 'jobs'
export type PhoneMainTab = 'projects' | 'personal' | 'email' | 'settings'

export type PhoneRoute =
  | { name: 'projects' }
  | { name: 'email' }
  | { name: 'emailCompose'; accountId?: string }
  | { name: 'emailThread'; accountId: string; threadId: string }
  | { name: 'emailAgent'; accountId: string; threadId: string; conversationId: string }
  | { name: 'settings' }
  | { name: 'pair'; code: string }
  | { name: 'personal'; tab: PersonalTab }
  | { name: 'personalConversation'; conversationId: string }
  | { name: 'project'; projectId: string; tab: ProjectTab }
  | { name: 'conversation'; projectId: string; conversationId: string }
  | { name: 'feature'; projectId: string; featureId: string }
  | { name: 'featureAgent'; projectId: string; featureId: string; agentId: string }
  | { name: 'hqPage'; projectId: string; pageId: string }

const conversationIdPattern = /^[A-Za-z0-9-]+$/
const featureIdPattern = /^[a-z0-9-]+$/
const agentIdPattern = /^agent-[a-z0-9-]+$/
const hqPageIdPattern = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*){0,7}$/
const emailAccountIdPattern = /^[a-z0-9][a-z0-9-]{0,119}$/
const emailThreadIdPattern = /^[A-Za-z0-9_-]{1,200}$/

/** Phone routes live in the hash, so the gateway serves one page for every path. */
export function parsePhoneRoute(hash: string): { route: PhoneRoute } {
  const segments = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (segments[0] === 'pair' && segments[1])
    return { route: { name: 'pair', code: segments[1] } }
  if (segments[0] === 'email') {
    if (segments[1] === 'compose') {
      const accountId = segments[2]
      return {
        route:
          accountId && emailAccountIdPattern.test(accountId)
            ? { name: 'emailCompose', accountId }
            : { name: 'emailCompose' },
      }
    }
    const accountId = segments[1]
    const threadId = segments[2]
    if (
      accountId &&
      threadId &&
      emailAccountIdPattern.test(accountId) &&
      emailThreadIdPattern.test(threadId)
    ) {
      if (
        segments[3] === 'agent' &&
        segments[4] &&
        conversationIdPattern.test(segments[4])
      )
        return {
          route: {
            name: 'emailAgent',
            accountId,
            threadId,
            conversationId: segments[4],
          },
        }
      return { route: { name: 'emailThread', accountId, threadId } }
    }
    return { route: { name: 'email' } }
  }
  if (segments[0] === 'settings') return { route: { name: 'settings' } }
  if (segments[0] === 'personal') {
    if (segments[1] === 'c' && segments[2] && conversationIdPattern.test(segments[2]))
      return {
        route: { name: 'personalConversation', conversationId: segments[2] },
      }
    return {
      route: {
        name: 'personal',
        tab: segments[1] === 'jobs' ? 'jobs' : 'conversations',
      },
    }
  }
  const projectId = segments[0] === 'p' ? segments[1] : undefined
  if (!projectId || !/^[a-f0-9]{16}$/.test(projectId))
    return { route: { name: 'projects' } }
  const [, , section, id, child, childId] = segments
  if (section === 'hq' && id) {
    const pageId = segments.slice(3).join('/')
    if (hqPageIdPattern.test(pageId))
      return { route: { name: 'hqPage', projectId, pageId } }
  }
  if (section === 'c' && id && conversationIdPattern.test(id))
    return { route: { name: 'conversation', projectId, conversationId: id } }
  if (section === 'f' && id && featureIdPattern.test(id)) {
    if (child === 'a' && childId && agentIdPattern.test(childId))
      return {
        route: { name: 'featureAgent', projectId, featureId: id, agentId: childId },
      }
    return { route: { name: 'feature', projectId, featureId: id } }
  }
  return {
    route: {
      name: 'project',
      projectId,
      tab:
        section === 'features' ? 'features' : section === 'hq' ? 'hq' : 'conversations',
    },
  }
}

export function phoneHref(route: PhoneRoute): string {
  if (route.name === 'pair') return `#/pair/${route.code}`
  if (route.name === 'email') return '#/email'
  if (route.name === 'emailCompose')
    return route.accountId ? `#/email/compose/${route.accountId}` : '#/email/compose'
  if (route.name === 'emailThread') return `#/email/${route.accountId}/${route.threadId}`
  if (route.name === 'emailAgent')
    return `#/email/${route.accountId}/${route.threadId}/agent/${route.conversationId}`
  if (route.name === 'settings') return '#/settings'
  if (route.name === 'personal')
    return route.tab === 'jobs' ? '#/personal/jobs' : '#/personal'
  if (route.name === 'personalConversation') return `#/personal/c/${route.conversationId}`
  if (route.name === 'project')
    return route.tab === 'features'
      ? `#/p/${route.projectId}/features`
      : route.tab === 'hq'
        ? `#/p/${route.projectId}/hq`
        : `#/p/${route.projectId}`
  if (route.name === 'hqPage') return `#/p/${route.projectId}/hq/${route.pageId}`
  if (route.name === 'conversation')
    return `#/p/${route.projectId}/c/${route.conversationId}`
  if (route.name === 'feature') return `#/p/${route.projectId}/f/${route.featureId}`
  if (route.name === 'featureAgent')
    return `#/p/${route.projectId}/f/${route.featureId}/a/${route.agentId}`
  return '#/'
}

export function usePhoneRoute(): { route: PhoneRoute } {
  const [route, setRoute] = useState(() => parsePhoneRoute(window.location.hash).route)
  useEffect(() => {
    const update = (): void => setRoute(parsePhoneRoute(window.location.hash).route)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return { route }
}
