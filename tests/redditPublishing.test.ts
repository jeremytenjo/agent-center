import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PublishingFailure,
  type PublishingAccount,
  type PublishingPayload,
} from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import { redditAdapter } from '../src/modules/content/core/publishing/publishingAdapters/reddit/reddit'
import { exchangePublishingOAuth } from '../src/modules/content/core/publishing/publishingOAuth/publishingOAuth'
import { defaultPublishingRegistry } from '../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'

const token = 'mock-access-token'
const account: PublishingAccount = {
  id: 'account-1',
  destination: 'reddit',
  externalId: 't2_abc',
  displayName: 'u/builder',
  username: 'builder',
  permissions: [],
  capabilities: ['text', 'markdown', 'immediate'],
  checkedAt: Date.now(),
  connected: true,
}
const payload = (overrides: Partial<PublishingPayload> = {}): PublishingPayload => ({
  projectId: 'project',
  contentId: 'content',
  revision: 'revision',
  destination: 'reddit',
  adapterVersion: 1,
  title: 'We shipped faster builds',
  text: ['Builds are **twice** as fast.'],
  media: [],
  options: { subreddit: 'r/programming' },
  ...overrides,
})
type Call = { method: string; url: string; body: URLSearchParams; headers: Headers }

const mockReddit = (respond: (call: Call) => Response) => {
  const calls: Call[] = []
  const { adapter } = redditAdapter({
    fetch: async (input, init) => {
      const call = {
        method: init?.method ?? 'GET',
        url: String(input),
        body: new URLSearchParams(
          init?.body ? Buffer.from(init.body as Uint8Array).toString() : '',
        ),
        headers: new Headers(init?.headers),
      }
      calls.push(call)
      return respond(call)
    },
  })
  return { adapter, calls }
}

test('Reddit is registered and keeps Markdown while joining threads and dropping local images', () => {
  assert.ok(defaultPublishingRegistry.get('reddit'))
  const formatted = defaultPublishingRegistry.get('reddit')!.formatText!({
    text: [
      '# Launch\n\n**Bold** text with ![local](./shot.png) and ![hosted](https://i.example.com/a.png).',
      '- [x] shipped\n- [ ] next\n\n```md\n- [ ] not a task\n```',
    ],
  })
  assert.equal(
    formatted.text[0],
    '# Launch\n\n**Bold** text with  and ![hosted](https://i.example.com/a.png).\n\n- ☑ shipped\n- ☐ next\n\n```md\n- [ ] not a task\n```',
  )
  assert.equal(formatted.text.length, 1)
  assert.equal(formatted.warnings.length, 2)
})

test('Reddit validation requires a subreddit and a title, and refuses attachments', async () => {
  const { adapter } = mockReddit(() => new Response(null, { status: 500 }))
  const check = (value: PublishingPayload) =>
    adapter.validate({
      payload: value,
      account,
      project: {} as never,
      source: { path: '', milestones: [] },
    })
  assert.deepEqual((await check(payload())).errors, [])
  const invalid = await check(
    payload({
      title: ' ',
      options: { subreddit: 'not a subreddit!' },
      media: [{ name: 'a.png', fingerprint: 'f', size: 1 }],
    }),
  )
  assert.equal(invalid.errors.length, 3)
})

test('Reddit connects, submits a self post with a User-Agent, and verifies it', async () => {
  const { adapter, calls } = mockReddit((call) => {
    if (call.url.endsWith('/api/v1/me'))
      return Response.json({ id: 'abc', name: 'builder' })
    if (call.url.endsWith('/api/submit'))
      return Response.json({
        json: {
          errors: [],
          data: {
            name: 't3_xyz',
            url: 'https://www.reddit.com/r/programming/comments/xyz/we_shipped/',
          },
        },
      })
    return Response.json({
      data: {
        children: [
          {
            data: {
              name: 't3_xyz',
              author: 'builder',
              subreddit: 'programming',
              title: 'We shipped faster builds',
            },
          },
        ],
      },
    })
  })
  const { identity } = await adapter.connect!({ token, project: {} as never })
  assert.equal(identity.externalId, 't2_abc')
  assert.equal(identity.username, 'builder')

  const { receipt } = await adapter.publish!({
    payload: payload({
      options: { subreddit: 'r/programming', nsfw: true, flairId: 'abc-1' },
    }),
    account,
    token,
    part: 0,
    previous: [],
    media: [],
  })
  assert.equal(receipt.id, 't3_xyz')
  const submit = calls[1]!
  assert.equal(submit.method, 'POST')
  assert.equal(submit.url, 'https://oauth.reddit.com/api/submit')
  assert.equal(submit.headers.get('content-type'), 'application/x-www-form-urlencoded')
  assert.match(submit.headers.get('user-agent') ?? '', /agent-center/)
  assert.equal(submit.headers.get('authorization'), 'Bearer ' + token)
  assert.equal(submit.body.get('sr'), 'programming')
  assert.equal(submit.body.get('kind'), 'self')
  assert.equal(submit.body.get('text'), 'Builds are **twice** as fast.')
  assert.equal(submit.body.get('nsfw'), 'true')
  assert.equal(submit.body.get('flair_id'), 'abc-1')

  const { verified } = await adapter.verify!({
    token,
    account,
    receipt,
    payload: payload(),
  })
  assert.equal(verified, true)
  assert.equal(calls[2]!.url, 'https://oauth.reddit.com/api/info?id=t3_xyz')
})

test('Reddit maps its in-body errors: rate limits retry, other errors reject', async () => {
  const respondWith = (code: string) =>
    mockReddit(() =>
      Response.json({ json: { errors: [[code, 'try again later', 'ratelimit']] } }),
    ).adapter
  const publish = (code: string) =>
    respondWith(code).publish!({
      payload: payload(),
      account,
      token,
      part: 0,
      previous: [],
      media: [],
    })
  await assert.rejects(
    publish('RATELIMIT'),
    (error) => error instanceof PublishingFailure && error.kind === 'retryable',
  )
  await assert.rejects(
    publish('SUBREDDIT_NOEXIST'),
    (error) => error instanceof PublishingFailure && error.kind === 'rejected',
  )
})

test('Reddit edits post text, refuses title changes, and deletes idempotently', async () => {
  const { adapter, calls } = mockReddit((call) =>
    call.url.endsWith('/api/editusertext')
      ? Response.json({ json: { errors: [] } })
      : Response.json({}),
  )
  const receipt = {
    id: 't3_xyz',
    at: new Date().toISOString(),
    verification: 'provider-confirmed' as const,
  }
  await adapter.update!({
    token,
    account,
    receipt,
    payload: payload({ text: ['Edited'] }),
    previous: payload(),
  })
  assert.equal(calls[0]!.body.get('thing_id'), 't3_xyz')
  assert.equal(calls[0]!.body.get('text'), 'Edited')
  await assert.rejects(
    adapter.update!({
      token,
      account,
      receipt,
      payload: payload({ title: 'New title' }),
      previous: payload(),
    }),
    /cannot change a post title/,
  )
  assert.deepEqual(
    await adapter.remove!({ token, account, receipt, payload: payload() }),
    {
      removed: true,
    },
  )
  assert.equal(calls.at(-1)!.url, 'https://oauth.reddit.com/api/del')
  assert.equal(calls.at(-1)!.body.get('id'), 't3_xyz')
})

test('Reddit token requests use Basic client auth and the configured headers', async (t) => {
  const { adapter } = redditAdapter()
  let seen: { headers: Headers; body: URLSearchParams } | undefined
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init?: RequestInit) => {
    seen = {
      headers: new Headers(init?.headers),
      body: new URLSearchParams(String(init?.body)),
    }
    return Response.json({
      access_token: 'access-token-value',
      refresh_token: 'refresh-token-value',
      expires_in: 86400,
      scope: 'identity submit read edit',
      token_type: 'bearer',
    })
  })
  const { credential } = await exchangePublishingOAuth({
    config: adapter.oauth!,
    clientId: 'client-id-123',
    code: 'code',
    verifier: 'verifier',
  })
  assert.equal(
    seen?.headers.get('authorization'),
    'Basic ' + Buffer.from('client-id-123:').toString('base64'),
  )
  assert.match(seen?.headers.get('user-agent') ?? '', /agent-center/)
  assert.equal(seen?.body.get('grant_type'), 'authorization_code')
  assert.equal(credential.refreshToken, 'refresh-token-value')
  assert.deepEqual(credential.scopes, ['identity', 'submit', 'read', 'edit'])
  assert.equal(adapter.oauth?.authorizationParams?.duration, 'permanent')
})
