const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Project API areas a paired phone may call. Every request still requires a
 * paired device cookie and same-origin headers, and the gateway never forwards
 * the desktop host token.
 */
const allowedProjectPrefixes: RegExp[] = [
  /^\/api\/health$/,
  /^\/api\/events$/,
  /^\/api\/agent-types(\/|$)/,
  /^\/api\/agent-models(\/|$)/,
  /^\/api\/agents(\/|$)/,
  /^\/api\/agent-conversations(\/|$)/,
  /^\/api\/features(\/|$)/,
  /^\/api\/hq(\/|$)/,
  /^\/api\/source-control(\/|$)/,
  /^\/api\/project(\/|$)/,
  /^\/api\/workspaces?(\/|$)/,
  /^\/api\/npm-scripts(\/|$)/,
  /^\/api\/content(\/|$)/,
  /^\/api\/handoffs(\/|$)/,
  /^\/api\/initiatives(\/|$)/,
  /^\/api\/(claude|codex|antigravity)-accounts?(\/|$)/,
  /^\/api\/providers?(\/|$)/,
  /^\/api\/provider-source(\/|$)/,
  /^\/api\/computer-use(\/|$)/,
  /^\/api\/terminal\/processes(\/|$)/,
  /^\/api\/agent-runtime(\/|$)/,
  /^\/api\/notifications(\/|$)/,
]

/** Extra routes allowed on `/personal/api/*` (Personal Assistant Jobs & Email). */
const personalAllowedPrefixes: RegExp[] = [
  /^\/api\/jobs(\/|$)/,
  /^\/api\/email(\/|$)/,
]

export function isPhoneApiRequestAllowed(props: { method: string; pathname: string }): {
  allowed: boolean
} {
  const method = props.method.toUpperCase()
  if (!allowedMethods.has(method)) return { allowed: false }
  return {
    allowed: allowedProjectPrefixes.some((pattern) => pattern.test(props.pathname)),
  }
}

export function isPersonalPhoneApiRequestAllowed(props: {
  method: string
  pathname: string
}): { allowed: boolean } {
  if (isPhoneApiRequestAllowed(props).allowed) return { allowed: true }
  const method = props.method.toUpperCase()
  if (!allowedMethods.has(method)) return { allowed: false }
  return {
    allowed: personalAllowedPrefixes.some((pattern) => pattern.test(props.pathname)),
  }
}
