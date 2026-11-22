import type { Cookie, Session } from 'electron'

/**
 * Chromium caps persistent cookie lifetime at 400 days. Session cookies are
 * promoted to this lifetime so website logins in content tabs survive an app
 * restart instead of being discarded with the browsing session.
 */
const PERSISTENT_COOKIE_SECONDS = 400 * 24 * 60 * 60
const FLUSH_TIMEOUT_MS = 1500

export function cookieUrl(
  cookie: Pick<Cookie, 'domain' | 'path' | 'secure'>,
): string | null {
  const host = (cookie.domain ?? '').replace(/^\./, '')
  if (!host) return null
  const protocol = cookie.secure ? 'https' : 'http'
  const path = cookie.path?.startsWith('/') ? cookie.path : `/${cookie.path ?? ''}`
  return `${protocol}://${host}${path}`
}

/**
 * Stores a session cookie as a persistent cookie. Returns false when the
 * cookie already has an expiry or cannot be addressed by a URL.
 */
export async function persistSessionCookie(props: {
  session: Session
  cookie: Cookie
}): Promise<boolean> {
  if (props.cookie.expirationDate !== undefined) return false
  const url = cookieUrl(props.cookie)
  if (!url) return false
  await props.session.cookies.set({
    url,
    name: props.cookie.name,
    value: props.cookie.value,
    ...(props.cookie.hostOnly
      ? {}
      : props.cookie.domain
        ? { domain: props.cookie.domain }
        : {}),
    ...(props.cookie.path ? { path: props.cookie.path } : {}),
    secure: props.cookie.secure,
    httpOnly: props.cookie.httpOnly,
    sameSite: props.cookie.sameSite,
    expirationDate: Math.floor(Date.now() / 1000) + PERSISTENT_COOKIE_SECONDS,
  })
  return true
}

/** Promotes session cookies that were loaded from a previous run. */
export async function persistExistingSessionCookies(props: {
  session: Session
}): Promise<number> {
  const cookies = await props.session.cookies.get({})
  let persisted = 0
  for (const cookie of cookies) {
    try {
      if (await persistSessionCookie({ session: props.session, cookie })) persisted += 1
    } catch {
      /* Leave cookies that cannot be copied to the persistent store. */
    }
  }
  return persisted
}

/** Promotes future session cookies as soon as a website sets them. */
export function watchSessionCookies(props: { session: Session }): () => void {
  const changed = (
    _event: { preventDefault: () => void; readonly defaultPrevented: boolean },
    cookie: Cookie,
    _cause: string,
    removed: boolean,
  ): void => {
    if (removed || cookie.expirationDate !== undefined) return
    void persistSessionCookie({ session: props.session, cookie }).catch(() => undefined)
  }
  props.session.cookies.on('changed', changed)
  return () => props.session.cookies.removeListener('changed', changed)
}

/** Writes cookies and site storage before the app exits. */
export async function flushWebSession(props: { session: Session }): Promise<void> {
  await Promise.race([
    props.session.cookies.flushStore().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, FLUSH_TIMEOUT_MS)),
  ])
  try {
    props.session.flushStorageData()
  } catch {
    /* The session may already be shutting down. */
  }
}
