import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

const source = readFileSync('src/modules/phoneAccess/ui/public/sw.js', 'utf8')
const origin = 'https://agent.example:8443'

test('a notification navigates the already open PWA to the mail thread before focusing it', async () => {
  const handlers = new Map<string, (event: any) => void>()
  const actions: string[] = []
  const client = {
    url: `${origin}/p/aaaaaaaaaaaaaaaa/#/`,
    navigate: async (target: string) => {
      actions.push(`navigate:${target}`)
      return client
    },
    focus: async () => {
      actions.push('focus')
      return client
    },
    postMessage: (message: { url: string }) => actions.push(`message:${message.url}`),
  }
  runInNewContext(source, {
    URL,
    self: {
      location: { origin },
      addEventListener: (name: string, handle: (event: any) => void) =>
        handlers.set(name, handle),
      clients: {
        matchAll: async () => [client],
        openWindow: async () => {
          actions.push('open')
        },
      },
    },
  })
  let work: Promise<void> | undefined
  const target = `${origin}/personal/#/email/work?thread=t-1`
  handlers.get('notificationclick')?.({
    notification: { close() {}, data: { url: target } },
    waitUntil: (promise: Promise<void>) => {
      work = promise
    },
  })
  await work
  assert.deepEqual(actions, [`navigate:${target}`, `message:${target}`, 'focus'])
})

test('the service worker sets and clears badges while showing every push notification', async () => {
  const handlers = new Map<string, (event: any) => void>()
  const badges: number[] = []
  const notifications: unknown[] = []
  runInNewContext(source, {
    URL,
    navigator: {
      setAppBadge: async (count: number) => {
        badges.push(count)
      },
      clearAppBadge: async () => {
        badges.push(0)
      },
    },
    self: {
      location: { origin },
      addEventListener: (name: string, handle: (event: any) => void) =>
        handlers.set(name, handle),
      registration: {
        showNotification: async (title: string, options: unknown) => {
          notifications.push({ title, options })
        },
      },
    },
  })
  for (const count of [5, 0]) {
    let work: Promise<void> | undefined
    handlers.get('push')?.({
      data: {
        json: () => ({
          title: 'Email',
          url: '/personal/#/email/work?thread=t-1',
          unreadCount: count,
        }),
      },
      waitUntil: (promise: Promise<void>) => {
        work = promise
      },
    })
    await work
  }
  assert.deepEqual(badges, [5, 0])
  assert.equal(notifications.length, 2)
})

test('the app shell worker never intercepts personal or project API reads', () => {
  const handlers = new Map<string, (event: any) => void>()
  runInNewContext(source, {
    URL,
    self: {
      location: { origin },
      addEventListener: (name: string, handle: (event: any) => void) =>
        handlers.set(name, handle),
    },
  })
  for (const path of [
    '/personal/api/email/threads',
    '/p/aaaaaaaaaaaaaaaa/api/agent-conversations',
    '/gateway/session',
  ]) {
    let intercepted = false
    handlers.get('fetch')?.({
      request: { url: origin + path, method: 'GET', mode: 'cors' },
      respondWith: () => {
        intercepted = true
      },
    })
    assert.equal(intercepted, false, path)
  }
})

test('offline mail and project navigation falls back to the public cached app shell', async () => {
  const handlers = new Map<string, (event: any) => void>()
  runInNewContext(source, {
    URL,
    Response,
    fetch: async () => {
      throw new Error('Offline')
    },
    caches: {
      open: async () => ({
        match: async (key: string) =>
          key === '/' ? new Response('Cached app shell') : undefined,
      }),
    },
    self: {
      location: { origin },
      addEventListener: (name: string, handler: (event: any) => void) =>
        handlers.set(name, handler),
    },
  })
  for (const path of ['/personal/#/email/work?thread=t-1', '/p/aaaaaaaaaaaaaaaa/#/']) {
    let work: Promise<Response> | undefined
    handlers.get('fetch')?.({
      request: { url: `${origin}${path}`, mode: 'navigate', method: 'GET' },
      respondWith: (promise: Promise<Response>) => {
        work = promise
      },
    })
    assert.equal(await (await work)?.text(), 'Cached app shell')
  }
})

test('the share target stores files locally and redirects to the Assistant with an opaque import id', async () => {
  const handlers = new Map<string, (event: any) => void>()
  const stored = new Map<string, Response>()
  const id = '4cf1d34f-8eb8-4ab2-a6b7-fab0e4f16a7f'
  runInNewContext(source, {
    URL,
    Response,
    File,
    crypto: { randomUUID: () => id },
    caches: {
      open: async () => ({
        put: async (key: string, response: Response) => {
          stored.set(key, response)
        },
      }),
    },
    self: {
      location: { origin },
      addEventListener: (name: string, handler: (event: any) => void) =>
        handlers.set(name, handler),
    },
  })
  const data = new FormData()
  data.set('text', 'Shared private text')
  data.append('files', new File(['notes'], 'notes.txt', { type: 'text/plain' }))
  let work: Promise<Response> | undefined
  handlers.get('fetch')?.({
    request: {
      url: `${origin}/share-target`,
      method: 'POST',
      formData: async () => data,
    },
    respondWith: (promise: Promise<Response>) => {
      work = promise
    },
  })
  const response = await work
  assert.equal(response?.status, 303)
  assert.equal(
    response?.headers.get('location'),
    `${origin}/personal/?share=${id}#/personal-assistant`,
  )
  const restored = await stored.get(`/shared/${id}`)?.formData()
  assert.equal(restored?.get('text'), 'Shared private text')
  const file = restored?.get('files')
  assert.ok(file instanceof File)
  assert.equal(file.name, 'notes.txt')
})

test('a new service worker keeps the hashed assets older builds cached', async () => {
  const handlers = new Map<string, (event: any) => void>()
  const stores = new Map<string, Map<string, string>>()
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, string>()
    stores.set(name, store)
    return {
      keys: async () => [...store.keys()].map((url) => ({ url })),
      match: async (request: { url: string }) => store.get(request.url),
      put: async (request: { url: string }, response: string) => {
        store.set(request.url, response)
      },
    }
  }
  stores.set(
    'agent-center-phone-old',
    new Map([
      [`${origin}/`, 'old page'],
      [`${origin}/assets/EmailPage-a.js`, 'email'],
      [`${origin}/assets/App-old.js`, 'old app'],
    ]),
  )
  stores.set('agent-center-phone-shares-v1', new Map([[`${origin}/shared/1`, 'share']]))
  runInNewContext(source, {
    URL,
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    self: {
      location: { origin },
      addEventListener: (name: string, handle: (event: any) => void) =>
        handlers.set(name, handle),
      clients: { claim: async () => undefined },
    },
  })
  let work: Promise<void> | undefined
  handlers.get('activate')?.({
    waitUntil: (promise: Promise<void>) => {
      work = promise
    },
  })
  await work
  assert.deepEqual([...stores.keys()].sort(), [
    'agent-center-phone-__BUILD_ID__',
    'agent-center-phone-shares-v1',
  ])
  assert.deepEqual([...stores.get('agent-center-phone-__BUILD_ID__')!.keys()].sort(), [
    `${origin}/assets/App-old.js`,
    `${origin}/assets/EmailPage-a.js`,
  ])
})
