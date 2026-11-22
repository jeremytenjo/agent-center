import assert from 'node:assert/strict'
import test from 'node:test'
import type { Cookie, Session } from 'electron'

import {
  cookieUrl,
  flushWebSession,
  persistExistingSessionCookies,
  persistSessionCookie,
  watchSessionCookies,
} from '../desktop/sessionPersistence/sessionPersistence'

function cookie(overrides: Partial<Cookie> = {}): Cookie {
  return {
    name: 'session',
    value: 'token',
    domain: '.example.com',
    hostOnly: false,
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
    session: true,
    ...overrides,
  } as Cookie
}

function sessionCookie(overrides: Partial<Cookie> = {}): Cookie {
  return cookie({ session: true, expirationDate: undefined, ...overrides })
}

test('builds cookie URLs and skips cookies without a domain', () => {
  assert.equal(
    cookieUrl({ domain: '.example.com', path: '/app', secure: true }),
    'https://example.com/app',
  )
  assert.equal(
    cookieUrl({ domain: '127.0.0.1', path: '/', secure: false }),
    'http://127.0.0.1/',
  )
  assert.equal(cookieUrl({ domain: '', path: '/', secure: false }), null)
})

test('promotes session cookies to persistent cookies without changing their fields', async () => {
  const sets: Parameters<Session['cookies']['set']>[0][] = []
  const session = {
    cookies: {
      set: async (details: Parameters<Session['cookies']['set']>[0]) => {
        sets.push(details)
      },
    },
  } as unknown as Session
  const before = Math.floor(Date.now() / 1000)
  assert.equal(
    await persistSessionCookie({
      session,
      cookie: sessionCookie({ name: 'login', value: 'abc' }),
    }),
    true,
  )
  assert.equal(sets.length, 1)
  assert.equal(sets[0].name, 'login')
  assert.equal(sets[0].value, 'abc')
  assert.equal(sets[0].domain, '.example.com')
  assert.equal(sets[0].path, '/')
  assert.equal(sets[0].secure, true)
  assert.equal(sets[0].httpOnly, true)
  assert.equal(sets[0].sameSite, 'lax')
  assert.ok((sets[0].expirationDate ?? 0) >= before + 400 * 24 * 60 * 60)
})

test('leaves already-persistent cookies alone and omits host-only domains', async () => {
  const sets: Parameters<Session['cookies']['set']>[0][] = []
  const session = {
    cookies: {
      set: async (details: Parameters<Session['cookies']['set']>[0]) => {
        sets.push(details)
      },
    },
  } as unknown as Session
  assert.equal(
    await persistSessionCookie({
      session,
      cookie: cookie({ expirationDate: 2000000000 }),
    }),
    false,
  )
  assert.equal(sets.length, 0)
  assert.equal(
    await persistSessionCookie({
      session,
      cookie: sessionCookie({ hostOnly: true }),
    }),
    true,
  )
  assert.equal(sets[0].domain, undefined)
})

test('promotes existing session cookies and reports the count', async () => {
  const sets: Parameters<Session['cookies']['set']>[0][] = []
  const session = {
    cookies: {
      get: async () => [
        sessionCookie({ name: 'one' }),
        cookie({ name: 'persistent', expirationDate: 2000000000 }),
        sessionCookie({ name: 'two' }),
      ],
      set: async (details: Parameters<Session['cookies']['set']>[0]) => {
        sets.push(details)
      },
    },
  } as unknown as Session
  assert.equal(await persistExistingSessionCookies({ session }), 2)
  assert.deepEqual(
    sets.map((details) => details.name),
    ['one', 'two'],
  )
})

test('watches new session cookies and flushes cookies plus storage', async () => {
  const sets: Parameters<Session['cookies']['set']>[0][] = []
  let changed:
    | ((
        event: { preventDefault: () => void; defaultPrevented: boolean },
        cookie: Cookie,
        cause: string,
        removed: boolean,
      ) => void)
    | undefined
  let removedListener = false
  let flushedCookies = false
  let flushedStorage = false
  const session = {
    cookies: {
      on: (
        _event: 'changed',
        listener: (
          event: { preventDefault: () => void; defaultPrevented: boolean },
          cookie: Cookie,
          cause: string,
          removed: boolean,
        ) => void,
      ) => {
        changed = listener
      },
      removeListener: () => {
        removedListener = true
      },
      set: async (details: Parameters<Session['cookies']['set']>[0]) => {
        sets.push(details)
      },
      flushStore: async () => {
        flushedCookies = true
      },
    },
    flushStorageData: () => {
      flushedStorage = true
    },
  } as unknown as Session
  const stop = watchSessionCookies({ session })
  changed?.(
    { preventDefault: () => undefined, defaultPrevented: false },
    sessionCookie(),
    'explicit',
    false,
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(sets.length, 1)
  stop()
  assert.equal(removedListener, true)
  await flushWebSession({ session })
  assert.equal(flushedCookies, true)
  assert.equal(flushedStorage, true)
})
