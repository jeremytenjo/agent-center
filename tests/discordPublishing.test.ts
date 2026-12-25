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
import {
  DISCORD_MAX_ATTACHMENT_BYTES,
  DISCORD_MAX_ATTACHMENTS,
} from '../src/modules/content/core/publishing/publishingAdapters/discord/utils/discordMedia/discordMedia'
import { defaultPublishingRegistry } from '../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingRequestSchema } from '../src/schemas/publishing.schema'

const WEBHOOK_ID = '112233445566778899'
const WEBHOOK_TOKEN = 'a'.repeat(68)
const WEBHOOK_URL = `https://discord.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`
const BASE = `https://discord.com/api/v10/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`
const GUILD = '223344556677889900'
const CHANNEL = '334455667788990011'
const MESSAGE = '445566778899001122'

type Call = {
  method: string
  url: string
  body: string
  bytes: Buffer
  contentType: string
}
const recorder = (respond: (call: Call) => Response) => {
  const calls: Call[] = []
  const fetch = async (input: unknown, init?: RequestInit) => {
    const raw = init?.body instanceof Uint8Array ? Buffer.from(init.body) : undefined
    const call = {
      method: init?.method ?? 'GET',
      url: String(input),
      body: raw ? raw.toString('latin1') : String(init?.body ?? ''),
      bytes: raw ?? Buffer.alloc(0),
      contentType:
        ((init?.headers ?? {}) as Record<string, string>)['Content-Type'] ?? '',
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

test('long segments split under the message limit', async () => {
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
  assert.equal(errors.length, 1)
  assert.match(errors[0]!, /characters/)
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

/** Splits a recorded multipart body into its named parts. */
const formParts = (call: Call) => {
  const boundary = /boundary=(.+)$/.exec(call.contentType)![1]!
  return call.body
    .split('--' + boundary)
    .slice(1, -1)
    .map((chunk) => {
      const [head, ...rest] = chunk.replace(/^\r\n/, '').split('\r\n\r\n')
      return {
        name: /name="([^"]+)"/.exec(head!)![1]!,
        filename: /filename="([^"]+)"/.exec(head!)?.[1],
        type: /Content-Type: (.+)/i.exec(head!)?.[1],
        value: rest.join('\r\n\r\n').replace(/\r\n$/, ''),
      }
    })
}
const clip = (name: string, content: string, alt?: string) => ({
  info: {
    name,
    fingerprint: 'fp-' + name,
    size: content.length,
    ...(alt ? { alt } : {}),
  },
  bytes: Buffer.from(content, 'latin1'),
})
const validate = (overrides: Partial<PublishingPayload>) =>
  defaultPublishingRegistry.get('discord')!.validate({
    payload: payload(overrides),
    project: {} as never,
    source: { path: '', milestones: [] },
  })

test('Discord offers images, video and several attachments', () => {
  const adapter = defaultPublishingRegistry.get('discord')!
  for (const capability of ['images', 'video', 'multiple-media'] as const)
    assert.ok(adapter.capabilities.includes(capability))
})

test('media is uploaded as multipart attachments on the first message', async () => {
  const { calls, fetch } = recorder(() => json({ id: MESSAGE, channel_id: CHANNEL }))
  const { adapter } = discordAdapter({ fetch })
  const media = [
    clip('demo "one".mp4', 'MP4BYTESÿ\u0000', 'First clip'),
    clip('shot.JPG', 'JPEGBYTES'),
    clip('b.mov', 'MOV'),
  ]
  const { receipt } = await adapter.publish!({
    payload: payload({ media: media.map((item) => item.info) }),
    account,
    token: WEBHOOK_URL,
    part: 0,
    previous: [],
    media,
  })
  assert.equal(receipt.id, MESSAGE)
  assert.equal(calls[0]!.url, BASE + '?wait=true')
  assert.equal(calls[0]!.method, 'POST')
  assert.match(calls[0]!.contentType, /^multipart\/form-data; boundary=/)
  const parts = formParts(calls[0]!)
  assert.deepEqual(
    parts.map((part) => part.name),
    ['payload_json', 'files[0]', 'files[1]', 'files[2]'],
  )
  assert.equal(parts[0]!.type, 'application/json')
  assert.deepEqual(JSON.parse(parts[0]!.value), {
    content: 'Release is out.',
    allowed_mentions: { parse: [] },
    attachments: [
      { id: 0, filename: 'demo _one_.mp4', description: 'First clip' },
      { id: 1, filename: 'shot.JPG' },
      { id: 2, filename: 'b.mov' },
    ],
  })
  assert.deepEqual(
    parts.slice(1).map((part) => [part.filename, part.type, part.value]),
    [
      ['demo _one_.mp4', 'video/mp4', 'MP4BYTESÿ\u0000'],
      ['shot.JPG', 'image/jpeg', 'JPEGBYTES'],
      ['b.mov', 'video/quicktime', 'MOV'],
    ],
  )
})

test('text-only posts stay JSON, and split posts attach media to part 0 only', async () => {
  const { calls, fetch } = recorder(() => json({ id: MESSAGE, channel_id: CHANNEL }))
  const { adapter } = discordAdapter({ fetch })
  const media = [clip('a.png', 'PNG'), clip('b.webm', 'WEBM')]
  const split = payload({
    text: ['First part.', 'Second part.'],
    media: media.map((item) => item.info),
  })
  for (const part of [0, 1])
    await adapter.publish!({
      payload: split,
      account,
      token: WEBHOOK_URL,
      part,
      previous: [],
      media,
    })
  const first = formParts(calls[0]!)
  assert.deepEqual(
    first.map((item) => [item.name, item.type]),
    [
      ['payload_json', 'application/json'],
      ['files[0]', 'image/png'],
      ['files[1]', 'video/webm'],
    ],
  )
  assert.equal(JSON.parse(first[0]!.value).content, 'First part.')
  assert.equal(calls[1]!.contentType, 'application/json')
  assert.deepEqual(JSON.parse(calls[1]!.body), {
    content: 'Second part.',
    allowed_mentions: { parse: [] },
  })

  await adapter.publish!({
    payload: payload({}),
    account,
    token: WEBHOOK_URL,
    part: 0,
    previous: [],
    media: [],
  })
  assert.equal(calls[2]!.contentType, 'application/json')
})

test('a failed attachment upload is uncertain, like a JSON post', async () => {
  const { adapter } = discordAdapter({
    fetch: (async () => new Response('', { status: 502 })) as typeof fetch,
  })
  await assert.rejects(
    adapter.publish!({
      payload: payload({ media: [clip('a.png', 'PNG').info] }),
      account,
      token: WEBHOOK_URL,
      part: 0,
      previous: [],
      media: [clip('a.png', 'PNG')],
    }),
    (error: { kind?: string }) => error.kind === 'uncertain',
  )
})

test('validation limits attachment count, size and type, and warns on split posts', async () => {
  const file = (name: string, size = 1) => ({ name, fingerprint: name, size })
  assert.deepEqual((await validate({ media: [file('a.png'), file('b.mp4')] })).errors, [])

  const tooMany = await validate({
    media: Array.from({ length: DISCORD_MAX_ATTACHMENTS + 1 }, (_, i) =>
      file(i + '.png'),
    ),
  })
  assert.deepEqual(tooMany.errors, [
    'Discord accepts at most 10 attachments per message.',
  ])

  const oversize = await validate({
    media: [
      file('ok.mp4', DISCORD_MAX_ATTACHMENT_BYTES),
      file('big.mp4', DISCORD_MAX_ATTACHMENT_BYTES + 1),
    ],
  })
  assert.equal(oversize.errors.length, 1)
  assert.match(oversize.errors[0]!, /big\.mp4 is over Discord's 10 MiB/)

  const badType = await validate({ media: [file('notes.pdf'), file('pic.avif')] })
  assert.equal(badType.errors.length, 2)
  assert.match(badType.errors[0]!, /notes\.pdf is not a file type/)

  const split = await validate({ text: ['One.', 'Two.'], media: [file('a.png')] })
  assert.ok(split.warnings.includes('Selected media attaches to the first message only.'))
  const single = await validate({ media: [file('a.png')] })
  assert.ok(!single.warnings.some((warning) => /first message/.test(warning)))
})

test('text edits keep attachments, and edits that change media are rejected', async () => {
  const { calls, fetch } = recorder(() => json({ id: MESSAGE, channel_id: CHANNEL }))
  const { adapter } = discordAdapter({ fetch })
  const receipt = {
    id: MESSAGE,
    at: new Date().toISOString(),
    verification: 'provider-confirmed' as const,
  }
  const media = [{ name: 'a.mp4', fingerprint: 'one', size: 1 }]
  await adapter.update!({
    token: WEBHOOK_URL,
    account,
    receipt,
    payload: payload({ text: ['Edited.'], media }),
    previous: payload({ media }),
  })
  assert.equal(calls[0]!.method, 'PATCH')
  assert.equal(calls[0]!.contentType, 'application/json')
  const body = JSON.parse(calls[0]!.body)
  assert.equal(body.content, 'Edited.')
  assert.equal('attachments' in body, false)

  for (const changed of [
    [],
    [{ ...media[0]!, fingerprint: 'two' }],
    [...media, ...media],
  ])
    await assert.rejects(
      adapter.update!({
        token: WEBHOOK_URL,
        account,
        receipt,
        payload: payload({ text: ['Edited.'], media: changed }),
        previous: payload({ media }),
      }),
      /republish to change attachments/,
    )
  assert.equal(calls.length, 1)
})
