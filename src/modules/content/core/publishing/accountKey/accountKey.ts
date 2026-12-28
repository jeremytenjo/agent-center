/**
 * How committed files name a publishing account: `destination:handle`
 * (`x:@SocialSeedHQ`), the same on every Mac, never a local id. Browser-safe:
 * Content Studio matches planned sends with it too.
 */

/** An account's handle: its `@username` when it has one, else its display name. */
export function accountHandle(props: {
  destination: string
  username?: string
  displayName: string
}): string {
  return props.username ? '@' + props.username.replace(/^@+/, '') : props.displayName
}

/** `destination:handle`, the name a committed schedule uses for an account. */
export const accountKey = (props: { destination: string; handle: string }): string =>
  `${props.destination}:${props.handle}`

const sameHandle = (left: string, right: string): boolean =>
  left.trim().replace(/^@+/, '').toLowerCase() ===
  right.trim().replace(/^@+/, '').toLowerCase()

/** Whether an account is the one a committed `destination:handle` names. */
export function matchesAccountKey(props: {
  key: string
  account: { destination: string; username?: string; displayName: string }
}): boolean {
  const separator = props.key.indexOf(':')
  if (separator <= 0) return false
  const destination = props.key.slice(0, separator)
  const handle = props.key.slice(separator + 1)
  if (destination !== props.account.destination) return false
  return (
    sameHandle(handle, accountHandle(props.account)) ||
    sameHandle(handle, props.account.displayName)
  )
}
