/**
 * Pages of the app behind the phone gateway. A project's pages live under
 * `/p/<id>/`, the global pages (Projects, Personal Assistant, Email,
 * Settings) under `/personal/`, and the route after that is the same hash
 * route the desktop app uses.
 */
export type PhoneTarget =
  | { kind: 'projects' }
  | { kind: 'settings' }
  | { kind: 'personal'; conversationId?: string }
  | { kind: 'email'; accountId?: string; threadId?: string }
  | { kind: 'project'; projectId: string; section?: 'chat' | 'hq' }
  | { kind: 'conversation'; projectId: string; conversationId: string }
  | { kind: 'feature'; projectId: string; featureId: string; agentId?: string }

const query = (params: Record<string, string | undefined>): string => {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([name, value]) => {
    if (value) search.set(name, value)
  })
  return search.size ? `?${search.toString()}` : ''
}

export function phonePageUrl(target: PhoneTarget): string {
  if (target.kind === 'projects') return '/personal/#/projects'
  if (target.kind === 'settings') return '/personal/#/settings'
  if (target.kind === 'personal')
    return `/personal/#/personal-assistant${query({ conversation: target.conversationId })}`
  if (target.kind === 'email')
    return target.accountId
      ? `/personal/#/email/${encodeURIComponent(target.accountId)}${query({ thread: target.threadId })}`
      : '/personal/#/email'
  const base = `/p/${target.projectId}/#/`
  if (target.kind === 'project') return target.section === 'hq' ? `${base}hq` : base
  if (target.kind === 'conversation')
    return `${base}${query({ conversation: target.conversationId })}`
  return `${base}${query({ agentFeature: target.featureId, agent: target.agentId })}`
}

const projectIdPattern = /^[a-f0-9]{16}$/
const idPattern = /^[A-Za-z0-9_-]{1,200}$/

/**
 * The page for a link from the phone app before it became the main app
 * (`/#/p/<id>/c/<conversation>`, `/#/email/<account>/<thread>`, …), so pairing
 * QR codes, Home Screen bookmarks and notifications that are already out keep
 * working. Anything else opens the Projects page.
 */
export function legacyPhonePageUrl(hash: string): string {
  const [pathname, queryString] = hash.replace(/^#\/?/, '').split('?')
  const segments = pathname.split('/').filter(Boolean)
  const params = new URLSearchParams(queryString)
  const valid = (value: string | undefined): value is string =>
    Boolean(value && idPattern.test(value))
  const [first, second, third, fourth] = segments
  if (first === 'settings') return phonePageUrl({ kind: 'settings' })
  if (first === 'personal')
    return phonePageUrl({
      kind: 'personal',
      ...(second === 'c' && valid(third) ? { conversationId: third } : {}),
    })
  if (first === 'email') {
    const threadId = valid(third) ? third : (params.get('thread') ?? undefined)
    return phonePageUrl({
      kind: 'email',
      ...(valid(second) && second !== 'compose' ? { accountId: second } : {}),
      ...(valid(second) && second !== 'compose' && valid(threadId) ? { threadId } : {}),
    })
  }
  if (first === 'personal-assistant')
    return phonePageUrl({
      kind: 'personal',
      conversationId: params.get('conversation') ?? undefined,
    })
  if (first === 'p' && second && projectIdPattern.test(second)) {
    if (third === 'c' && valid(fourth))
      return phonePageUrl({
        kind: 'conversation',
        projectId: second,
        conversationId: fourth,
      })
    if (third === 'f' && valid(fourth))
      return phonePageUrl({
        kind: 'feature',
        projectId: second,
        featureId: fourth,
        ...(segments[4] === 'a' && valid(segments[5]) ? { agentId: segments[5] } : {}),
      })
    return phonePageUrl({
      kind: 'project',
      projectId: second,
      ...(third === 'hq' ? { section: 'hq' as const } : {}),
    })
  }
  return phonePageUrl({ kind: 'projects' })
}
