import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { get } from 'node:http'
import test from 'node:test'
import {
  publishingOAuth,
  publishingOauthRedirect,
} from '../src/modules/content/core/publishing/publishingOAuth/publishingOAuth'
import { scheduledPublicationTime } from '../src/modules/content/ui/ContentStudio/Publishing/utils/scheduledPublicationTime'

function callback(props: { url: URL }) {
  return new Promise<number | undefined>((resolve, reject) => {
    get(props.url, (response) => {
      response.resume()
      resolve(response.statusCode)
    }).once('error', reject)
  })
}

test('publishing OAuth rejects an unrelated callback and exchanges the valid code using PKCE', async (t) => {
  let auth: URL | undefined
  const scopes = 'tweet.read tweet.write users.read offline.access'
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const form = new URLSearchParams(String(init.body))
    assert.equal(url, 'https://api.x.com/2/oauth2/token')
    assert.equal(form.get('code'), 'local-fixture-code')
    assert.equal(form.get('redirect_uri'), publishingOauthRedirect)
    const challenge = createHash('sha256')
      .update(form.get('code_verifier') ?? '')
      .digest('base64url')
    assert.equal(challenge, auth?.searchParams.get('code_challenge'))
    return Response.json({
      access_token: 'fixture-access',
      refresh_token: 'fixture-refresh',
      token_type: 'bearer',
      expires_in: 7200,
      scope: scopes,
    })
  })
  const { credential } = await publishingOAuth({
    config: {
      authorizationUrl: 'https://x.com/i/oauth2/authorize',
      tokenUrl: 'https://api.x.com/2/oauth2/token',
      scopes: scopes.split(' '),
      mediaScopes: ['media.write'],
    },
    clientId: 'fixture-client',
    media: false,
    openBrowser: async (url) => {
      auth = new URL(url)
      assert.equal(auth.searchParams.get('scope'), scopes)
      assert.equal(auth.searchParams.get('code_challenge_method'), 'S256')
      const incorrect = new URL(publishingOauthRedirect)
      incorrect.search = new URLSearchParams({
        state: 'unrelated',
        code: 'forged',
      }).toString()
      assert.equal(await callback({ url: incorrect }), 400)
      const correct = new URL(publishingOauthRedirect)
      correct.search = new URLSearchParams({
        state: auth.searchParams.get('state')!,
        code: 'local-fixture-code',
      }).toString()
      assert.equal(await callback({ url: correct }), 200)
    },
  })
  assert.equal(credential.refreshToken, 'fixture-refresh')
  assert.deepEqual(credential.scopes, scopes.split(' '))
})

test('scheduling handles IANA time zones and ambiguous daylight saving times', () => {
  assert.equal(
    scheduledPublicationTime({ local: '2026-12-05T10:30', timeZone: 'America/Toronto' })
      .scheduledAt,
    '2026-12-05T15:30:00.000Z',
  )
  assert.equal(
    scheduledPublicationTime({ local: '2026-12-05T10:30', timeZone: 'Asia/Kathmandu' })
      .scheduledAt,
    '2026-12-05T04:45:00.000Z',
  )
  assert.throws(
    () =>
      scheduledPublicationTime({
        local: '2026-11-01T01:30',
        timeZone: 'America/Toronto',
      }),
    /occurs twice/,
  )
  assert.throws(
    () =>
      scheduledPublicationTime({
        local: '2026-03-08T02:30',
        timeZone: 'America/Toronto',
      }),
    /does not exist/,
  )
})
