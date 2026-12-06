import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  PublishingAccount,
  PublishingPayload,
} from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import {
  blueskyAdapter,
  blueskyFacets,
  blueskyTextLength,
} from '../src/modules/content/core/publishing/publishingAdapters/bluesky/bluesky'
import {
  mastodonAdapter,
  mastodonServer,
  mastodonTextLength,
} from '../src/modules/content/core/publishing/publishingAdapters/mastodon/mastodon'
import {
  devToAdapter,
  devToTags,
} from '../src/modules/content/core/publishing/publishingAdapters/devTo/devTo'
import { defaultPublishingRegistry } from '../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'

type Call = { method: string; url: string; headers: Headers; body: string }
const recorder = (respond: (call: Call) => Response) => {
  const calls: Call[] = []
  const fetch = async (input: unknown, init?: RequestInit) => {
    const call = {
      method: init?.method ?? 'GET',
      url: String(input),
      headers: new Headers(init?.headers),
      body:
        init?.body instanceof Uint8Array
          ? Buffer.from(init.body).toString('latin1')
          : String(init?.body ?? ''),
    }
    calls.push(call)
    return respond(call)
  }
  return { calls, fetch: fetch as typeof globalThis.fetch }
}
const account = (overrides: Partial<PublishingAccount>): PublishingAccount => ({
  id: 'account',
  destination: 'test',
  externalId: 'external',
  displayName: 'Builder',
  permissions: [],
  capabilities: [],
  checkedAt: Date.now(),
  connected: true,
  ...overrides,
})
const payload = (overrides: Partial<PublishingPayload>): PublishingPayload => ({
  projectId: 'project',
  contentId: 'content',
  revision: 'revision',
  destination: 'test',
  adapterVersion: 1,
  title: 'Faster builds',
  text: ['Builds are faster.'],
  media: [],
  options: {},
  ...overrides,
})
const receiptFor = (id: string) => ({
  id,
  at: new Date().toISOString(),
  verification: 'provider-confirmed' as const,
})

test('the registry offers Bluesky and Mastodon for personal accounts and DEV with an API key', () => {
  const bluesky = defaultPublishingRegistry.get('bluesky')!
  const mastodon = defaultPublishingRegistry.get('mastodon')!
  const devTo = defaultPublishingRegistry.get('dev-to')!
  assert.equal(bluesky.accountTargetScope, 'any')
  assert.equal(mastodon.accountTargetScope, 'any')
  assert.equal(devTo.accountTarget, undefined)
  assert.equal(devTo.capabilities.includes('delete'), false)
  assert.equal(bluesky.capabilities.includes('update'), false)
})

test('Bluesky counts graphemes, links URLs and hashtags with byte offsets, and threads long posts', () => {
  assert.equal(blueskyTextLength({ text: 'héllo 👩‍💻' }).length, 7)
  const text = 'Ünïcode first: see https://example.com/a. #release'
  const { facets } = blueskyFacets({ text })
  const bytes = Buffer.from(text)
  const slice = (facet: (typeof facets)[number]) =>
    bytes.subarray(facet.index.byteStart, facet.index.byteEnd).toString()
  assert.equal(slice(facets[0]!), 'https://example.com/a')
  assert.equal(slice(facets[1]!), '#release')
  const long = Array.from({ length: 30 }, (_, index) => `Sentence ${index}.`).join(' ')
  const formatted = defaultPublishingRegistry.get('bluesky')!.formatText!({
    text: ['**Launch**\n\n' + long],
  })
  assert.ok(formatted.text.length > 1)
  formatted.text.forEach((post) =>
    assert.ok(blueskyTextLength({ text: post }).length <= 300),
  )
})

test('Bluesky signs in with an app password, uploads images, posts and replies in a thread', async () => {
  const did = 'did:plc:abcdefghijklmnopqrstuvwx'
  const { calls, fetch } = recorder((call) => {
    if (call.url.endsWith('createSession'))
      return Response.json({
        did,
        handle: 'builder.bsky.social',
        accessJwt: 'access-jwt-value-123456',
        didDoc: {
          service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.example.com' }],
        },
      })
    if (call.url.endsWith('uploadBlob'))
      return Response.json({ blob: { $type: 'blob', ref: { $link: 'cid' }, size: 3 } })
    if (call.url.includes('getRecord'))
      return Response.json({
        uri: `at://${did}/app.bsky.feed.post/first`,
        cid: 'bafy-first-cid',
      })
    return Response.json({
      uri: `at://${did}/app.bsky.feed.post/${calls.length}`,
      cid: 'bafy-new-cid',
    })
  })
  const { adapter } = blueskyAdapter({ fetch })
  const { identity } = await adapter.connect!({
    token: 'app-password-1234',
    target: '@builder.bsky.social',
    project: {} as never,
  })
  assert.equal(identity.externalId, did)
  assert.equal(calls[0]!.headers.get('authorization'), null)
  assert.deepEqual(JSON.parse(calls[0]!.body), {
    identifier: 'builder.bsky.social',
    password: 'app-password-1234',
  })
  const connected = account({ externalId: did, username: 'builder.bsky.social' })
  const media = [
    {
      info: { name: 'shot.png', fingerprint: 'f', size: 3, alt: 'Screenshot' },
      bytes: Buffer.from('png'),
    },
  ]
  const first = await adapter.publish!({
    payload: payload({ text: ['Read https://example.com', 'Second'] }),
    account: connected,
    token: 'app-password-1234',
    part: 0,
    previous: [],
    media,
  })
  const created = calls.find((call) => call.url.endsWith('createRecord'))!
  assert.equal(created.url, 'https://pds.example.com/xrpc/com.atproto.repo.createRecord')
  assert.equal(created.headers.get('authorization'), 'Bearer access-jwt-value-123456')
  const record = JSON.parse(created.body).record
  assert.equal(record.embed.images[0].alt, 'Screenshot')
  assert.equal(record.facets[0].features[0].uri, 'https://example.com')
  assert.match(first.receipt.url!, /^https:\/\/bsky\.app\/profile\/did:plc:/)
  // The session is reused instead of signing in again.
  assert.equal(calls.filter((call) => call.url.endsWith('createSession')).length, 1)

  await adapter.publish!({
    payload: payload({ text: ['First', 'Second'] }),
    account: connected,
    token: 'app-password-1234',
    part: 1,
    previous: [first.receipt],
    media: [],
  })
  const reply = JSON.parse(calls.at(-1)!.body).record.reply
  assert.equal(reply.root.cid, 'bafy-first-cid')
  assert.equal(reply.parent.cid, 'bafy-first-cid')

  await adapter.remove!({
    token: 'app-password-1234',
    account: connected,
    receipt: first.receipt,
    payload: payload({}),
  })
  assert.match(calls.at(-1)!.url, /deleteRecord$/)
})

test('Mastodon reads its server from a name, URL or handle and counts like the server', () => {
  assert.equal(mastodonServer({ target: 'Hachyderm.io' }).server, 'hachyderm.io')
  assert.equal(mastodonServer({ target: 'https://hachyderm.io/' }).server, 'hachyderm.io')
  assert.equal(mastodonServer({ target: '@you@fosstodon.org' }).server, 'fosstodon.org')
  assert.equal(mastodonServer({ target: 'hachyderm.io/1234' }).server, 'hachyderm.io')
  assert.equal(mastodonServer({ target: 'localhost' }).server, undefined)
  assert.equal(mastodonServer({ target: '127.0.0.1' }).server, undefined)
  assert.equal(
    mastodonTextLength({
      text: 'Hi @you@hachyderm.io https://example.com/very/long/path',
    }).length,
    'Hi @you '.length + 23,
  )
})

test('Mastodon connects per server, uploads media, posts once per idempotency key and edits text', async () => {
  const { calls, fetch } = recorder((call) => {
    if (call.url.endsWith('verify_credentials'))
      return Response.json({ id: '42', username: 'builder', display_name: 'Builder' })
    if (call.url.endsWith('/api/v2/media'))
      return Response.json({ id: 'm1', url: null }, { status: 202 })
    if (call.url.endsWith('/api/v1/media/m1'))
      return Response.json({ id: 'm1', url: 'https://x' })
    return Response.json({
      id: '100',
      url: 'https://hachyderm.io/@builder/100',
      uri: 'https://hachyderm.io/users/builder/statuses/100',
      account: { id: '42' },
      media_attachments: [{ id: 'm1' }],
    })
  })
  const { adapter } = mastodonAdapter({ fetch, pollDelayMs: 0 })
  const { identity } = await adapter.connect!({
    token: 'token-value',
    target: 'hachyderm.io',
    project: {} as never,
  })
  assert.equal(identity.externalId, 'hachyderm.io/42')
  assert.equal(calls[0]!.url, 'https://hachyderm.io/api/v1/accounts/verify_credentials')
  const connected = account({ externalId: identity.externalId })
  const posted = payload({
    options: { visibility: 'unlisted', contentWarning: 'Long thread' },
  })
  const { receipt } = await adapter.publish!({
    payload: posted,
    account: connected,
    token: 'token-value',
    part: 0,
    previous: [],
    media: [
      {
        info: { name: 'a.png', fingerprint: 'f', size: 3, alt: 'Alt' },
        bytes: Buffer.from('png'),
      },
    ],
  })
  assert.equal(receipt.id, '100')
  const upload = calls.find((call) => call.url.endsWith('/api/v2/media'))!
  assert.match(
    upload.headers.get('content-type') ?? '',
    /^multipart\/form-data; boundary=/,
  )
  assert.match(upload.body, /name="description"\r\n\r\nAlt/)
  const status = calls.find((call) => call.url.endsWith('/api/v1/statuses'))!
  assert.match(status.headers.get('idempotency-key') ?? '', /^[a-f0-9]{64}$/)
  assert.deepEqual(JSON.parse(status.body), {
    status: 'Builds are faster.',
    media_ids: ['m1'],
    visibility: 'unlisted',
    spoiler_text: 'Long thread',
  })
  assert.equal(
    (
      await adapter.verify!({
        token: 'token-value',
        account: connected,
        receipt,
        payload: posted,
      })
    ).verified,
    true,
  )

  await adapter.update!({
    token: 'token-value',
    account: connected,
    receipt,
    payload: payload({ text: ['Edited'] }),
    previous: payload({}),
  })
  const edit = calls.at(-1)!
  assert.equal(edit.method, 'PUT')
  assert.deepEqual(JSON.parse(edit.body).media_ids, ['m1'])
  const invalid = await adapter.validate({
    payload: payload({ options: { visibility: 'everyone' } }),
    project: {} as never,
    source: { path: '', milestones: [] },
  })
  assert.equal(invalid.errors.length, 1)
})

test('DEV posts Markdown articles with an api-key header, tags and draft state', async () => {
  assert.deepEqual(devToTags({ value: '#TypeScript, devtools' }), {
    tags: ['typescript', 'devtools'],
    valid: true,
  })
  assert.equal(devToTags({ value: 'a,b,c,d,e' }).valid, false)
  const { calls, fetch } = recorder((call) =>
    call.url.endsWith('/users/me')
      ? Response.json({ id: 7, username: 'builder', name: 'Builder' })
      : call.url.includes('/articles/me/all')
        ? Response.json([{ id: 99 }])
        : Response.json({ id: 99, url: 'https://dev.to/builder/faster-builds' }),
  )
  const { adapter } = devToAdapter({ fetch })
  const { identity } = await adapter.connect!({
    token: 'dev-api-key',
    project: {} as never,
  })
  assert.equal(identity.externalId, '7')
  assert.equal(calls[0]!.headers.get('api-key'), 'dev-api-key')
  assert.equal(calls[0]!.headers.get('authorization'), null)
  assert.equal(calls[0]!.headers.get('accept'), 'application/vnd.forem.api-v1+json')

  const formatted = adapter.formatText!({
    text: ['## Faster\n\n![local](./a.png)\n\n- [ ] keep task lists'],
  })
  assert.equal(formatted.text[0], '## Faster\n\n- [ ] keep task lists')
  const { receipt } = await adapter.publish!({
    payload: payload({
      text: formatted.text,
      description: 'How we made builds faster',
      options: {
        tags: 'typescript,devtools',
        draft: true,
        canonicalUrl: 'https://example.com/p',
      },
    }),
    account: account({}),
    token: 'dev-api-key',
    part: 0,
    previous: [],
    media: [],
  })
  assert.equal(receipt.draft, true)
  const { article } = JSON.parse(calls.at(-1)!.body)
  assert.deepEqual(article, {
    title: 'Faster builds',
    body_markdown: '## Faster\n\n- [ ] keep task lists',
    published: false,
    tags: ['typescript', 'devtools'],
    description: 'How we made builds faster',
    canonical_url: 'https://example.com/p',
  })
  assert.equal(
    (
      await adapter.verify!({
        token: 'dev-api-key',
        account: account({}),
        receipt,
        payload: payload({}),
      })
    ).verified,
    true,
  )
  await adapter.update!({
    token: 'dev-api-key',
    account: account({}),
    receipt,
    payload: payload({ text: ['Edited'] }),
    previous: payload({}),
  })
  assert.equal(calls.at(-1)!.method, 'PUT')
  assert.equal(calls.at(-1)!.url, 'https://dev.to/api/articles/99')
})
