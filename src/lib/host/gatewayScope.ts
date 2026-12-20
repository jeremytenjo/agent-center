/**
 * Behind the phone gateway one origin serves every project, so the page path
 * says which server the app talks to: `/p/<id>/` is a project and
 * `/personal/` is the Personal Assistant's global workspace (the Projects,
 * Personal Assistant, Email and Settings pages). The desktop app and a project
 * server opened directly serve the app at `/`, which has no gateway scope.
 */
export type GatewayScope = { kind: 'project'; projectId: string } | { kind: 'personal' }

const projectPath = /^\/p\/([a-f0-9]{16})(\/|$)/

export function gatewayScope(
  pathname: string = typeof window === 'undefined'
    ? '/'
    : (window.location?.pathname ?? '/'),
): GatewayScope | null {
  const project = projectPath.exec(pathname)
  if (project) return { kind: 'project', projectId: project[1] }
  if (pathname === '/personal' || pathname.startsWith('/personal/'))
    return { kind: 'personal' }
  return null
}

/** The prefix under which the gateway forwards this scope's API requests. */
export function gatewayApiBase(scope: GatewayScope): string {
  return scope.kind === 'project' ? `/p/${scope.projectId}` : '/personal'
}

/** The page for a scope and hash route, for example `/p/<id>/#/hq`. */
export function gatewayPageHref(props: { scope: GatewayScope; hash?: string }): string {
  const hash = props.hash ?? '#/'
  return `${gatewayApiBase(props.scope)}/${hash.startsWith('#') ? hash : `#${hash}`}`
}

/**
 * A link to a global page (`#/projects`, `#/email`, …). On a project page
 * behind the gateway it leaves for the personal scope, whose server owns those
 * pages; everywhere else the hash route is enough.
 */
export function globalPageHref(hash: string): string {
  return gatewayScope()?.kind === 'project'
    ? gatewayPageHref({ scope: { kind: 'personal' }, hash })
    : hash
}

/**
 * Where a route belongs when it opened on the other scope's page: a global page
 * on a project page moves to `/personal/`, and a project route on the personal
 * page opens the Projects page. Null when the route is where it belongs.
 */
export function gatewayRedirect(props: { global: boolean; hash: string }): string | null {
  const scope = gatewayScope()
  if (scope?.kind === 'project' && props.global)
    return gatewayPageHref({ scope: { kind: 'personal' }, hash: props.hash })
  if (scope?.kind === 'personal' && !props.global)
    return gatewayPageHref({ scope, hash: '#/projects' })
  return null
}
