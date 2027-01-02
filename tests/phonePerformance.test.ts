import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { brotliCompressSync, brotliDecompressSync, gunzipSync } from 'node:zlib'

import {
  acceptedEncoding,
  compressibleAnswer,
} from '../desktop/phoneGateway/compression/compression'
import { createPhoneGateway } from '../desktop/phoneGateway/createPhoneGateway/createPhoneGateway'
import { servePhoneStatic } from '../desktop/phoneGateway/servePhoneStatic/servePhoneStatic'
import {
  phonePrecacheFiles,
  type PrecacheBundleFile,
} from '../src/modules/phoneAccess/core/phonePrecache/phonePrecache'
import { createPhoneDevices } from '../src/modules/phoneAccess/server/phoneDevices/phoneDevices'
import { createPhonePairing } from '../src/modules/phoneAccess/server/phonePairing/phonePairing'
import { phoneProjectId } from '../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'
import { sendJson } from '../src/server/api/http/http'
import { apiGet, setApiBase } from '../src/utils/api/api/api'
import { persistedSwrConfig } from '../src/utils/api/apiCache/persistedSwrCache'

const temporary = (): string => mkdtempSync(join(tmpdir(), 'ac-phone-perf-'))

const listen = async (server: Server): Promise<string> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
const close = (server: Server) =>
  new Promise<void>((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })

test('the phone precaches only what the app starts with', () => {
  const chunk = (
    fileName: string,
    props: Partial<{
      isEntry: boolean
      imports: string[]
      dynamicImports: string[]
      css: string[]
    }> = {},
  ): PrecacheBundleFile => ({
    type: 'chunk',
    fileName,
    isEntry: props.isEntry ?? false,
    imports: props.imports ?? [],
    dynamicImports: props.dynamicImports ?? [],
    viteMetadata: { importedCss: new Set(props.css ?? []) },
  })
  const asset = (fileName: string): PrecacheBundleFile => ({ type: 'asset', fileName })
  const files = [
    chunk('assets/index-a.js', {
      isEntry: true,
      imports: ['assets/react-b.js'],
      dynamicImports: ['assets/App-c.js', 'assets/phone-d.js'],
      css: ['assets/index-a.css'],
    }),
    chunk('assets/react-b.js'),
    chunk('assets/App-c.js', {
      imports: ['assets/shared-e.js'],
      dynamicImports: ['assets/EmailPage-f.js'],
      css: ['assets/App-c.css'],
    }),
    chunk('assets/phone-d.js'),
    chunk('assets/shared-e.js'),
    chunk('assets/EmailPage-f.js', { imports: ['assets/grammar-g.js'] }),
    chunk('assets/grammar-g.js'),
    asset('assets/index-a.css'),
    asset('assets/App-c.css'),
    asset('assets/inter-latin-wght-normal-x1.woff2'),
    asset('assets/inter-cyrillic-wght-normal-x2.woff2'),
    asset('index.html'),
  ]
  assert.deepEqual(
    phonePrecacheFiles(Object.fromEntries(files.map((file) => [file.fileName, file]))),
    [
      '/assets/App-c.css',
      '/assets/App-c.js',
      '/assets/index-a.css',
      '/assets/index-a.js',
      '/assets/inter-latin-wght-normal-x1.woff2',
      '/assets/phone-d.js',
      '/assets/react-b.js',
      '/assets/shared-e.js',
    ],
  )
})

test('the gateway picks the best encoding the phone accepts', () => {
  assert.equal(acceptedEncoding('gzip, deflate, br, zstd'), 'br')
  assert.equal(acceptedEncoding('gzip, deflate'), 'gzip')
  assert.equal(acceptedEncoding('br;q=0, gzip;q=0.5'), 'gzip')
  assert.equal(acceptedEncoding('identity'), null)
  assert.equal(acceptedEncoding(undefined), null)
  const answer = (type: string, extra: Record<string, string> = {}) =>
    compressibleAnswer({ statusCode: 200, headers: { 'content-type': type, ...extra } })
  assert.equal(answer('application/json; charset=utf-8'), true)
  assert.equal(answer('text/event-stream'), false, 'events must arrive at once')
  assert.equal(answer('image/png'), false)
  assert.equal(answer('application/json', { 'content-encoding': 'gzip' }), false)
  assert.equal(
    compressibleAnswer({
      statusCode: 304,
      headers: { 'content-type': 'application/json' },
    }),
    false,
  )
})

test('built assets are sent in the compressed copy the phone accepts', async () => {
  const directory = temporary()
  mkdirSync(join(directory, 'assets'))
  const source = 'export const app = 1;'.repeat(200)
  writeFileSync(join(directory, 'index.html'), '<!doctype html>')
  writeFileSync(join(directory, 'assets', 'App-x.js'), source)
  writeFileSync(join(directory, 'assets', 'App-x.js.br'), brotliCompressSync(source))
  const server = createServer((request, response) =>
    servePhoneStatic({
      directory,
      pathname: new URL(request.url ?? '/', 'http://x').pathname,
      response,
      encoding: acceptedEncoding(request.headers['accept-encoding']),
    }),
  )
  const base = await listen(server)
  try {
    const raw = await rawGet(`${base}/assets/App-x.js`, { 'Accept-Encoding': 'br' })
    assert.equal(raw.headers['content-encoding'], 'br')
    assert.equal(raw.headers.vary, 'Accept-Encoding')
    assert.equal(brotliDecompressSync(raw.body).toString(), source)
    // No `.gz` copy: the plain file, never a mislabeled one.
    const plain = await rawGet(`${base}/assets/App-x.js`, { 'Accept-Encoding': 'gzip' })
    assert.equal(plain.headers['content-encoding'], undefined)
    assert.equal(plain.body.toString(), source)
  } finally {
    await close(server)
  }
})

test('the gateway compresses JSON but passes event streams through untouched', async () => {
  const root = temporary()
  const staticDirectory = join(root, 'phone')
  mkdirSync(staticDirectory)
  writeFileSync(join(staticDirectory, 'index.html'), '<!doctype html>')
  const body = JSON.stringify({
    messages: Array.from({ length: 200 }, (_, i) => `m${i}`),
  })
  const project = createServer((request, response) => {
    if (request.url === '/api/events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.end('data: {}\n\n')
      return
    }
    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Length': body.length,
    })
    response.end(body)
  })
  const projectUrl = await listen(project)
  const pairing = createPhonePairing()
  const directory = join(root, 'repo')
  const gateway = createPhoneGateway({
    port: 0,
    staticDirectory,
    devices: createPhoneDevices({ file: join(root, 'devices.json') }),
    pairing,
    projects: () => [{ name: 'Repo', path: directory, available: true }],
    serverFor: async () => ({ url: projectUrl }),
    pushPublicKey: () => 'public-key',
    reportError: () => undefined,
  })
  await gateway.listen()
  const base = `http://127.0.0.1:${gateway.port()}`
  try {
    const paired = await fetch(`${base}/gateway/pair`, {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: pairing.issue().code, name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0]!
    const api = `${base}/p/${phoneProjectId({ directory }).id}/api`
    const json = await rawGet(`${api}/agents/sidebar`, {
      cookie,
      'Accept-Encoding': 'gzip',
    })
    assert.equal(json.headers['content-encoding'], 'gzip')
    assert.equal(json.headers['content-length'], undefined)
    assert.equal(gunzipSync(json.body).toString(), body)
    assert.ok(json.body.length < body.length / 2)
    const events = await rawGet(`${api}/events`, { cookie, 'Accept-Encoding': 'gzip' })
    assert.equal(events.headers['content-encoding'], undefined)
    assert.equal(events.body.toString(), 'data: {}\n\n')
  } finally {
    await gateway.close()
    await close(project)
  }
})

test('an unchanged GET answers 304 and apiGet reuses the answer it parsed', async () => {
  let version = 1
  const requests: (string | undefined)[] = []
  const server = createServer((request, response) => {
    requests.push(request.headers['if-none-match'] as string | undefined)
    sendJson({ response, status: 200, body: { version, items: ['a', 'b'] } })
  })
  const base = await listen(server)
  setApiBase(base)
  try {
    const first = await apiGet<{ version: number }>({ path: '/api/thing' })
    const second = await apiGet<{ version: number }>({ path: '/api/thing' })
    assert.equal(requests[0], undefined)
    assert.match(requests[1] ?? '', /^".+"$/, 'the second request revalidates')
    assert.equal(second, first, 'a 304 returns the same parsed object')
    version = 2
    const third = await apiGet<{ version: number }>({ path: '/api/thing' })
    assert.equal(third.version, 2)
    // POST answers and errors carry no ETag.
    const post = await fetch(`${base}/api/thing`, { method: 'POST' })
    assert.equal(post.headers.get('etag'), null)
    assert.equal(post.headers.get('cache-control'), 'no-store')
  } finally {
    setApiBase('')
    await close(server)
  }
})

test('the persisted cache writes only changed answers and keeps the newest that fit', () => {
  const store = new Map<string, string>()
  let writes = 0
  const timers: (() => void)[] = []
  const listeners = new Map<string, () => void>()
  const globals = globalThis as Record<string, unknown>
  const previous = { window: globals.window, document: globals.document }
  globals.window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        writes += 1
        store.set(key, value)
      },
      removeItem: (key: string) => store.delete(key),
    },
    setTimeout: (run: () => void) => timers.push(run),
    clearTimeout: () => undefined,
    addEventListener: (name: string, run: () => void) => listeners.set(name, run),
  }
  globals.document = { addEventListener: () => undefined, visibilityState: 'visible' }
  try {
    const cache = persistedSwrConfig({ scope: 'test' }).provider!(new Map() as never)
    const big = 'x'.repeat(700_000)
    const data = { text: big }
    cache.set('/api/a', { data })
    cache.set('/api/b', { data: { text: big } })
    cache.set('/api/c', { data: { text: big } })
    timers.splice(0).forEach((run) => run())
    assert.equal(writes, 1)
    const stored = JSON.parse(store.get('ac_swr_cache_v2:test') ?? '[]') as [string][]
    assert.deepEqual(
      stored.map(([key]) => key),
      ['/api/b', '/api/c'],
      'the oldest entry is dropped to stay under the limit',
    )
    // A revalidation that kept the same data is not a change.
    cache.set('/api/a', { data, isValidating: true } as never)
    cache.set('/api/a', { data, isValidating: false } as never)
    timers.splice(0).forEach((run) => run())
    listeners.get('pagehide')?.()
    assert.equal(writes, 1)
  } finally {
    globals.window = previous.window
    globals.document = previous.document
  }
})

const withFakeStorage = (
  setItem: (store: Map<string, string>, key: string, value: string) => void,
  run: (props: { store: Map<string, string>; flush: () => void }) => void,
): void => {
  const store = new Map<string, string>()
  const timers: (() => void)[] = []
  const globals = globalThis as Record<string, unknown>
  const previous = { window: globals.window, document: globals.document }
  globals.window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => setItem(store, key, value),
      removeItem: (key: string) => store.delete(key),
    },
    setTimeout: (fire: () => void) => timers.push(fire),
    clearTimeout: () => undefined,
    addEventListener: () => undefined,
  }
  globals.document = { addEventListener: () => undefined, visibilityState: 'visible' }
  try {
    run({ store, flush: () => timers.splice(0).forEach((fire) => fire()) })
  } finally {
    globals.window = previous.window
    globals.document = previous.document
  }
}

test('the persisted cache skips saved answers older than a day', () => {
  withFakeStorage(
    (store, key, value) => store.set(key, value),
    ({ store }) => {
      const now = Date.now()
      store.set(
        'ac_swr_cache_v2:test',
        JSON.stringify([
          ['/api/fresh', { ok: 1 }, now - 60_000],
          ['/api/stale', { ok: 2 }, now - 2 * 24 * 60 * 60 * 1000],
          ['/api/untimed', { ok: 3 }],
        ]),
      )
      const cache = persistedSwrConfig({ scope: 'test' }).provider!(new Map() as never)
      assert.deepEqual(cache.get('/api/fresh')?.data, { ok: 1 })
      assert.equal(cache.get('/api/stale'), undefined)
      assert.equal(cache.get('/api/untimed'), undefined)
    },
  )
})

test('a write the quota refuses drops the stored copy instead of keeping it', () => {
  let limit = Infinity
  withFakeStorage(
    (store, key, value) => {
      if (value.length > limit) throw new Error('QuotaExceededError')
      store.set(key, value)
    },
    ({ store, flush }) => {
      const cache = persistedSwrConfig({ scope: 'test' }).provider!(new Map() as never)
      cache.set('/api/inbox', { data: { threads: ['old'] } })
      flush()
      assert.match(store.get('ac_swr_cache_v2:test') ?? '', /old/)
      limit = 10
      cache.set('/api/inbox', { data: { threads: ['new'] } })
      flush()
      assert.equal(store.has('ac_swr_cache_v2:test'), false, 'the old inbox is gone')
      limit = Infinity
      cache.set('/api/inbox', { data: { threads: ['newer'] } })
      flush()
      assert.match(store.get('ac_swr_cache_v2:test') ?? '', /newer/)
    },
  )
})

function rawGet(
  url: string,
  headers: Record<string, string>,
): Promise<{ headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    import('node:http').then(({ get }) => {
      get(url, { headers }, (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () =>
          resolve({ headers: response.headers, body: Buffer.concat(chunks) }),
        )
      }).on('error', reject)
    }, reject)
  })
}
