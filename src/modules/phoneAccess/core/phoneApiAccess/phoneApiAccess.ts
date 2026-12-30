/**
 * The project and Personal Assistant API a paired phone may call. The phone
 * runs the main app, so it gets every feature the desktop app has: files,
 * terminals, Git, project config, approvals, merges, publishing, email, jobs
 * and HQ (an approved decision, see docs/phone-access.md). The paired device
 * token is the boundary; whoever holds a paired phone controls these projects.
 *
 * Refused before they reach the project server:
 * - host lifecycle calls (`/api/desktop/shutdown`), which only the desktop app
 *   makes and which would take the phone's own project server down;
 * - scheduled-run triggers, which only the desktop scheduler fires;
 * - anything that is not a plain `/api/...` path (traversal, encoded dots or
 *   slashes, empty segments), so a request cannot escape the API.
 *
 * Routes the server guards with the desktop host token (handoff authorization,
 * approvals in a handoff run, trusted publishing) still refuse the phone: the
 * gateway never adds that token.
 */
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])

const apiPath = /^\/api(?:\/[A-Za-z0-9._~%:@!$&'()*+,;=-]+)+$/
const escapesPath = /(?:^|\/)\.{1,2}(?:\/|$)|%2e|%2f|%5c|\\/i

const hostOnly: { method: string; path: RegExp }[] = [
  { method: 'POST', path: /^\/api\/desktop\/shutdown$/ },
  {
    method: 'POST',
    path: /^\/api\/(?:jobs|recipes|scheduled-agents|content\/(?:publishing|generation))\/scheduled-runs$/,
  },
  { method: 'POST', path: /^\/api\/content\/publishing\/scheduled-plan$/ },
]

export function isPhoneApiRequestAllowed(props: { method: string; pathname: string }): {
  allowed: boolean
} {
  const method = props.method.toUpperCase()
  if (!methods.has(method)) return { allowed: false }
  if (!apiPath.test(props.pathname) || escapesPath.test(props.pathname))
    return { allowed: false }
  return {
    allowed: !hostOnly.some(
      (rule) => rule.method === method && rule.path.test(props.pathname),
    ),
  }
}

/** The Personal Assistant's API (`/personal/api/*`) is open to the same extent. */
export function isPersonalPhoneApiRequestAllowed(props: {
  method: string
  pathname: string
}): { allowed: boolean } {
  return isPhoneApiRequestAllowed(props)
}
