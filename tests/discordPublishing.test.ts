import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  PublishingAccount,
  PublishingPayload,
} from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import {
  DISCORD_MAX_LENGTH,
  discordAdapter,
  discordWebhook,
} from '../src/modules/content/core/publishing/publishingAdapters/discord/discord'
import { defaultPublishingRegistry } from '../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingRequestSchema } from '../src/schemas/publishing.schema'

const WEBHOOK_ID = '112233445566778899'
const WEBHOOK_TOKEN = 'a'.repeat(68)
const WEBHOOK_URL = `https://discord.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`
const BASE = `https://discord.com/api/v10/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`
const GUILD = '223344556677889900'
const CHANNEL = '334455667788990011'
const MESSAGE = '445566778899001122'

type Call = { method: string; url: string; body: string }
const recorder = (respond: (call: Call) => Response) => {
  const calls: Call[] = []
  const fetch = async (input: unknown, init?: RequestInit) => {
    const call = {
      method: init?.method ?? 'GET',
      url: String(input),
      body: String(init?.body ?? ''),
    }
    calls.push(call)
    return respond(call)
  }
  return { calls, fetch: fetch as typeof globalThis.fetch }
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
const account: PublishingAccount = {
  id: 'account',
  destination: 'discord',
  externalId: WEBHOOK_ID,
  displayName: 'Announcements',
  profileUrl: `https://discord.com/channels/${GUILD}/${CHANNEL}`,
  permissions: [],
  capabilities: [],
  checkedAt: Date.now(),
  connected: true,
}
const payload = (overrides: Partial<PublishingPayload>): PublishingPayload => ({
  projectId: 'project',
  contentId: 'content',
  revision: 'revision',
  destination: 'discord',
  adapterVersion: 1,
  title: 'Release',
  text: ['Release is out.'],
  media: [],
  options: {},
  ...overrides,
})

test('Discord is an API destination connected by a webhook URL, without an account target', () => {
  const adapter = defaultPublishingRegistry.get('discord')!
  assert.equal(adapter.label, 'Discord')
  assert.equal(adapter.accountTarget, undefined)
  assert.equal(adapter.oauth, undefined)
  assert.ok(adapter.capabilities.includes('delete'))
})

test('only Discord channel webhook URLs are accepted, normalised to the v10 API', () => {
  assert.equal(discordWebhook({ url: WEBHOOK_URL }).base, BASE)
  assert.equal(
    discordWebhook({
      url: `https://canary.discordapp.com/api/v9/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`,
    }).base,
    BASE,
  )
  assert.equal(
    discordWebhook({ url: 'https://example.com/api/webhooks/1/2' }).base,
    undefined,
  )
  assert.equal(
    discordWebhook({
      url: `http://discord.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`,
    }).base,
    undefined,
  )
})

test('connecting reads the webhook and records its channel link', async () => {
  const { calls, fetch } = recorder(() =>
    json({ id: WEBHOOK_ID, name: 'Announcements', guild_id: GUILD, channel_id: CHANNEL }),
  )
  const { adapter } = discordAdapter({ fetch })
  const { identity } = await adapter.connect!({
    token: WEBHOOK_URL,
    project: {} as never,
  })
  assert.equal(calls[0]!.url, BASE)
  assert.equal(identity.externalId, WEBHOOK_ID)
  assert.equal(identity.displayName, 'Announcements')
  assert.equal(identity.profileUrl, `https://discord.com/channels/${GUILD}/${CHANNEL}`)
  await assert.rejects(
    adapter.connect!({ token: 'not-a-webhook-url', project: {} as never }),
    /webhook URL/,
  )
})

test('publishing posts each part without pings, then verifies, edits and deletes it', async () => {
  const { calls, fetch } = recorder((call) =>
    call.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : json({ id: MESSAGE, channel_id: CHANNEL }),
  )
  const { adapter } = discordAdapter({ fetch })
  const { receipt } = await adapter.publish!({
    payload: payload({}),
    account,
    token: WEBHOOK_URL,
    part: 0,
    previous: [],
    media: [],
  })
  assert.equal(calls[0]!.url, BASE + '?wait=true')
  assert.deepEqual(JSON.parse(calls[0]!.body), {
    content: 'Release is out.',
    allowed_mentions: { parse: [] },
  })
  assert.equal(receipt.id, MESSAGE)
  assert.equal(receipt.url, `https://discord.com/channels/${GUILD}/${CHANNEL}/${MESSAGE}`)

  const { verified } = await adapter.verify!({
    token: WEBHOOK_URL,
    account,
    receipt,
    payload: payload({}),
  })
  assert.equal(verified, true)
  assert.equal(calls[1]!.url, BASE + '/messages/' + MESSAGE)

  await adapter.update!({
    token: WEBHOOK_URL,
    account,
    receipt,
    payload: payload({ text: ['Release is out, with notes.'] }),
    previous: payload({}),
  })
  assert.equal(calls[2]!.method, 'PATCH')
  assert.equal(JSON.parse(calls[2]!.body).content, 'Release is out, with notes.')

  assert.deepEqual(
    await adapter.remove!({ token: WEBHOOK_URL, account, receipt, payload: payload({}) }),
    { removed: true },
  )
  assert.equal(calls[3]!.method, 'DELETE')
})

test('long segments split under the message limit, and media is rejected', async () => {
  const adapter = defaultPublishingRegistry.get('discord')!
  const long = Array.from({ length: 60 }, () =>
    'A sentence about the release.'.repeat(2),
  ).join('\n\n')
  const formatted = adapter.formatText!({ text: [long, '**Short** second'] })
  assert.ok(formatted.text.length > 2)
  assert.ok(formatted.text.every((part) => part.length <= DISCORD_MAX_LENGTH))
  assert.equal(formatted.text.at(-1), '**Short** second')
  const { errors } = await adapter.validate({
    payload: payload({
      media: [{ name: 'a.png', fingerprint: 'f', size: 1 }],
      text: ['x'.repeat(DISCORD_MAX_LENGTH + 1)],
    }),
    project: {} as never,
    source: { path: '', milestones: [] },
  })
  assert.equal(errors.length, 2)
})

test('connect-key carries a pasted secret and rejects one with spaces', () => {
  const request = {
    operation: 'connect-key',
    destination: 'discord',
    secret: WEBHOOK_URL,
    ownership: 'project',
  }
  assert.equal(publishingRequestSchema.safeParse(request).success, true)
  assert.equal(
    publishingRequestSchema.safeParse({ ...request, secret: 'has a space' }).success,
    false,
  )
})
