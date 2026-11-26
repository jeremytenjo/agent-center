import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { CookiesSetDetails, Session } from 'electron'

import { cookieUrl } from '../sessionPersistence/sessionPersistence'
import { chromiumCookieKey, decryptChromiumCookie } from './utils/chromiumCookieCrypto'
import { browserCookieDatabase, type CookieBrowser } from './utils/cookieBrowsers'
import { cookieInSiteDomain, siteCookieDomain } from './utils/siteCookieDomain'

/** Seconds between 1601-01-01 (Chromium's epoch) and 1970-01-01. */
const CHROMIUM_EPOCH_OFFSET = 11644473600
const SAME_SITE: Record<string, CookiesSetDetails['sameSite']> = {
  '0': 'no_restriction',
  '1': 'lax',
  '2': 'strict',
}

type CookieRow = Record<string, unknown>

/**
 * Reads a site's cookies from a Chromium cookie database. The database is
 * copied first because the browser holds an exclusive lock while it runs.
 */
export function readChromiumCookies(props: {
  database: string
  key: Buffer
  domain: string
  now: number
}): { cookies: CookiesSetDetails[] } {
  const copyDir = mkdtempSync(path.join(tmpdir(), 'agent-center-cookies-'))
  try {
    const copy = path.join(copyDir, 'Cookies')
    copyFileSync(props.database, copy)
    ;['-journal', '-wal'].forEach((suffix) => {
      if (existsSync(props.database + suffix))
        copyFileSync(props.database + suffix, copy + suffix)
    })
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      const meta = db.prepare(`SELECT value FROM meta WHERE key = 'version'`).get() as
        | { value?: unknown }
        | undefined
      const databaseVersion = Number(meta?.value ?? 0)
      const statement = db.prepare('SELECT * FROM cookies')
      // Chromium timestamps (microseconds since 1601) exceed Number.MAX_SAFE_INTEGER.
      statement.setReadBigInts(true)
      const rows = statement.all() as CookieRow[]
      const cookies = rows.flatMap((row): CookiesSetDetails[] => {
        const hostKey = String(row.host_key ?? '')
        if (!cookieInSiteDomain({ hostKey, domain: props.domain })) return []
        // Partitioned cookies belong to another top-level site.
        if (row.top_frame_site_key) return []
        const expiresUtc = Number(row.expires_utc ?? 0)
        const expirationDate =
          expiresUtc > 0 ? Math.floor(expiresUtc / 1e6 - CHROMIUM_EPOCH_OFFSET) : undefined
        if (expirationDate !== undefined && expirationDate * 1000 <= props.now) return []
        const encrypted = row.encrypted_value as Uint8Array | null
        const value =
          encrypted && encrypted.length > 0
            ? decryptChromiumCookie({
                encrypted,
                key: props.key,
                hostKey,
                databaseVersion,
              }).value
            : String(row.value ?? '')
        if (value === null) return []
        const secure = Boolean(row.is_secure)
        const cookiePath = String(row.path || '/')
        const url = cookieUrl({ domain: hostKey, path: cookiePath, secure })
        if (!url) return []
        return [
          {
            url,
            name: String(row.name ?? ''),
            value,
            ...(hostKey.startsWith('.') ? { domain: hostKey } : {}),
            path: cookiePath,
            secure,
            httpOnly: Boolean(row.is_httponly),
            sameSite: SAME_SITE[String(row.samesite)] ?? 'unspecified',
            ...(expirationDate !== undefined ? { expirationDate } : {}),
          },
        ]
      })
      return { cookies }
    } finally {
      db.close()
    }
  } finally {
    rmSync(copyDir, { recursive: true, force: true })
  }
}

/** Reads the browser's cookie password. macOS asks the user to allow it. */
export function readKeychainPassword(props: {
  service: string
}): Promise<{ password: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/security',
      ['find-generic-password', '-w', '-s', props.service],
      { timeout: 120_000 },
      (failure, stdout) => {
        if (failure || !stdout.trim()) {
          reject(
            new Error(
              `Keychain access to "${props.service}" was denied or is unavailable.`,
            ),
          )
          return
        }
        resolve({ password: stdout.trim() })
      },
    )
  })
}

/**
 * Copies a site's cookies from a system browser into a preview session, so a
 * sign-in finished in that browser carries over to the in-app browser.
 */
export async function importBrowserCookies(props: {
  session: Session
  browser: CookieBrowser
  siteUrl: string
  home: string
  readPassword?: (props: { service: string }) => Promise<{ password: string }>
}): Promise<{ imported: number; domain: string }> {
  const site = new URL(props.siteUrl)
  if (!['http:', 'https:'].includes(site.protocol))
    throw new Error('Import sign-in needs a loaded website.')
  const domain = siteCookieDomain({ host: site.hostname }).domain
  const database = browserCookieDatabase({ browser: props.browser, home: props.home })
    .database
  if (!database) throw new Error(`${props.browser.name} has no cookie store to import.`)
  const password = (
    await (props.readPassword ?? readKeychainPassword)({
      service: props.browser.keychainService,
    })
  ).password
  const cookies = readChromiumCookies({
    database,
    key: chromiumCookieKey({ password }).key,
    domain,
    now: Date.now(),
  }).cookies
  let imported = 0
  await Promise.all(
    cookies.map(async (cookie) => {
      try {
        await props.session.cookies.set(cookie)
        imported += 1
      } catch {
        /* Skip cookies the preview session rejects. */
      }
    }),
  )
  await props.session.cookies.flushStore().catch(() => undefined)
  return { imported, domain }
}
