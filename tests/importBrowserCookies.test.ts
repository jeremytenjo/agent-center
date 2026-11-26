import assert from 'node:assert/strict'
import { createCipheriv, createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import {
  importBrowserCookies,
  readChromiumCookies,
} from '../desktop/importBrowserCookies/importBrowserCookies'
import {
  chromiumCookieKey,
  decryptChromiumCookie,
} from '../desktop/importBrowserCookies/utils/chromiumCookieCrypto'
import {
  browserCookieDatabase,
  cookieBrowsers,
  installedCookieBrowsers,
} from '../desktop/importBrowserCookies/utils/cookieBrowsers'
import {
  cookieInSiteDomain,
  siteCookieDomain,
} from '../desktop/importBrowserCookies/utils/siteCookieDomain'

const CHROMIUM_EPOCH_OFFSET = 11644473600
const key = chromiumCookieKey({ password: 'test-safe-storage' }).key

function encrypt(props: { value: string; hostKey: string; version: number }): Buffer {
  const plain =
    props.version >= 24
      ? Buffer.concat([
          createHash('sha256').update(props.hostKey).digest(),
          Buffer.from(props.value),
        ])
      : Buffer.from(props.value)
  const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20))
  return Buffer.concat([Buffer.from('v10'), cipher.update(plain), cipher.final()])
}

function chromiumTime(props: { unixSeconds: number }): number {
  return (props.unixSeconds + CHROMIUM_EPOCH_OFFSET) * 1e6
}

function createCookieDatabase(props: { file: string; version: number }): void {
  const db = new DatabaseSync(props.file)
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE cookies (
      host_key TEXT, top_frame_site_key TEXT, name TEXT, value TEXT,
      encrypted_value BLOB, path TEXT, expires_utc INTEGER, is_secure INTEGER,
      is_httponly INTEGER, samesite INTEGER
    );
  `)
  db.prepare(`INSERT INTO meta VALUES ('version', ?)`).run(String(props.version))
  const insert = db.prepare(
    'INSERT INTO cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const future = chromiumTime({ unixSeconds: Math.floor(Date.now() / 1000) + 3600 })
  const past = chromiumTime({ unixSeconds: Math.floor(Date.now() / 1000) - 3600 })
  const row = (props2: {
    hostKey: string
    name: string
    value: string
    expires?: number
    partition?: string
    secure?: number
    sameSite?: number
  }) =>
    insert.run(
      props2.hostKey,
      props2.partition ?? '',
      props2.name,
      '',
      encrypt({ value: props2.value, hostKey: props2.hostKey, version: props.version }),
      '/',
      props2.expires ?? future,
      props2.secure ?? 1,
      1,
      props2.sameSite ?? 1,
    )
  row({ hostKey: 'app.example.com', name: '__session', value: 'session-token' })
  row({ hostKey: '.example.com', name: '__client', value: 'client', sameSite: 0 })
  row({ hostKey: 'clerk.example.com', name: '__client_uat', value: '1', expires: 0 })
  row({ hostKey: 'other.test', name: 'foreign', value: 'nope' })
  row({ hostKey: 'app.example.com', name: 'expired', value: 'old', expires: past })
  row({
    hostKey: 'app.example.com',
    name: 'partitioned',
    value: 'embedded',
    partition: 'https://other.test',
  })
  db.prepare('INSERT INTO cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'localhost',
    '',
    'plain',
    'clear-value',
    Buffer.alloc(0),
    '/',
    0,
    0,
    0,
    -1,
  )
  db.close()
}

test('decrypts macOS Chromium cookies with and without the host hash prefix', () => {
  ;[23, 24].forEach((version) => {
    assert.equal(
      decryptChromiumCookie({
        encrypted: encrypt({ value: 'token', hostKey: '.example.com', version }),
        key,
        hostKey: '.example.com',
        databaseVersion: version,
      }).value,
      'token',
    )
  })
  assert.equal(
    decryptChromiumCookie({
      encrypted: Buffer.from('v11garbage'),
      key,
      hostKey: 'example.com',
      databaseVersion: 24,
    }).value,
    null,
  )
  assert.equal(
    decryptChromiumCookie({
      encrypted: encrypt({ value: 'token', hostKey: 'example.com', version: 23 }),
      key: chromiumCookieKey({ password: 'wrong' }).key,
      hostKey: 'example.com',
      databaseVersion: 23,
    }).value === 'token',
    false,
  )
})

test('scopes imports to the site registrable domain', () => {
  assert.equal(siteCookieDomain({ host: 'localhost' }).domain, 'localhost')
  assert.equal(siteCookieDomain({ host: '127.0.0.1' }).domain, '127.0.0.1')
  assert.equal(siteCookieDomain({ host: 'app.example.com' }).domain, 'example.com')
  assert.equal(siteCookieDomain({ host: 'shop.example.co.uk' }).domain, 'example.co.uk')
  assert.equal(cookieInSiteDomain({ hostKey: '.example.com', domain: 'example.com' }), true)
  assert.equal(
    cookieInSiteDomain({ hostKey: 'clerk.example.com', domain: 'example.com' }),
    true,
  )
  assert.equal(
    cookieInSiteDomain({ hostKey: 'notexample.com', domain: 'example.com' }),
    false,
  )
  assert.equal(cookieInSiteDomain({ hostKey: 'localhost', domain: 'localhost' }), true)
})

test('reads only live, unpartitioned cookies for the site domain', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ac-cookie-test-'))
  try {
    const file = path.join(dir, 'Cookies')
    createCookieDatabase({ file, version: 24 })
    const cookies = readChromiumCookies({
      database: file,
      key,
      domain: 'example.com',
      now: Date.now(),
    }).cookies
    assert.deepEqual(
      cookies.map((cookie) => [cookie.name, cookie.value]).sort(),
      [
        ['__client', 'client'],
        ['__client_uat', '1'],
        ['__session', 'session-token'],
      ],
    )
    const client = cookies.find((cookie) => cookie.name === '__client')!
    assert.equal(client.domain, '.example.com')
    assert.equal(client.url, 'https://example.com/')
    assert.equal(client.sameSite, 'no_restriction')
    const session = cookies.find((cookie) => cookie.name === '__session')!
    assert.equal(session.domain, undefined)
    assert.equal(session.httpOnly, true)
    assert.ok(session.expirationDate! > Date.now() / 1000)
    assert.equal(
      cookies.find((cookie) => cookie.name === '__client_uat')!.expirationDate,
      undefined,
    )

    const local = readChromiumCookies({
      database: file,
      key,
      domain: 'localhost',
      now: Date.now(),
    }).cookies
    assert.deepEqual(
      local.map((cookie) => [cookie.name, cookie.value, cookie.url, cookie.sameSite]),
      [['plain', 'clear-value', 'http://localhost/', 'unspecified']],
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('imports cookies into the preview session and finds browser stores', async () => {
  const home = mkdtempSync(path.join(tmpdir(), 'ac-cookie-home-'))
  try {
    const chrome = cookieBrowsers.find((browser) => browser.id === 'chrome')!
    const userData = path.join(home, 'Library/Application Support/Google/Chrome')
    mkdirSync(path.join(userData, 'Profile 2', 'Network'), { recursive: true })
    writeFileSync(
      path.join(userData, 'Local State'),
      JSON.stringify({ profile: { last_used: 'Profile 2' } }),
    )
    const file = path.join(userData, 'Profile 2', 'Network', 'Cookies')
    createCookieDatabase({ file, version: 24 })
    assert.equal(browserCookieDatabase({ browser: chrome, home }).database, file)
    assert.deepEqual(installedCookieBrowsers({ home, platform: 'linux' }).browsers, [])

    const set: { name?: string }[] = []
    let flushed = false
    const session = {
      cookies: {
        set: async (cookie: { name?: string }) => {
          if (cookie.name === '__client_uat') throw new Error('rejected')
          set.push(cookie)
        },
        flushStore: async () => {
          flushed = true
        },
      },
    }
    const services: string[] = []
    const result = await importBrowserCookies({
      session: session as never,
      browser: chrome,
      siteUrl: 'https://app.example.com/dashboard',
      home,
      readPassword: async (props) => {
        services.push(props.service)
        return { password: 'test-safe-storage' }
      },
    })
    assert.deepEqual(result, { imported: 2, domain: 'example.com' })
    assert.deepEqual(services, ['Chrome Safe Storage'])
    assert.deepEqual(set.map((cookie) => cookie.name).sort(), ['__client', '__session'])
    assert.equal(flushed, true)

    await assert.rejects(
      importBrowserCookies({
        session: session as never,
        browser: chrome,
        siteUrl: 'about:blank',
        home,
        readPassword: async () => ({ password: 'test-safe-storage' }),
      }),
      /loaded website/,
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
