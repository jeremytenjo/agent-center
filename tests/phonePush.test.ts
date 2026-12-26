import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createPhoneGateway,
  PHONE_PRESENCE_TTL_MS,
} from '../desktop/phoneGateway/createPhoneGateway/createPhoneGateway'
import { createPhonePushWatcher } from '../desktop/phoneGateway/createPhonePushWatcher/createPhonePushWatcher'
import {
  detectPushEvents,
  pushNotificationText,
  pushRoute,
  type PushAttention,
  type PushConversation,
} from '../src/modules/phoneAccess/core/phonePushEvents/phonePushEvents'
import {
  isAllowedPushEndpoint,
  type PhonePushPayload,
} from '../src/modules/phoneAccess/core/phonePushSubscription/phonePushSubscription'
import { createPhoneDevices } from '../src/modules/phoneAccess/server/phoneDevices/phoneDevices'
import { createPhonePairing } from '../src/modules/phoneAccess/server/phonePairing/phonePairing'
import { phoneProjectId } from '../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'
import {
  phonePushMessage,
  readPhonePushKeys,
} from '../src/modules/phoneAccess/server/phonePush/phonePush'
import { conversationAttention } from '../src/server/agents/runtimeRecovery/utils/conversationAttention/conversationAttention'

const temporary = (): string => mkdtempSync(join(tmpdir(), 'ac-push-'))

const subscription = {
  endpoint: 'https://web.push.apple.com/QGx1cmtfaWQ',
  keys: {
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQ',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
}

test('declarative push preserves legacy fields and includes the exact mail URL and unread badge', () => {
  const payload = {
    title: 'Mail',
    body: 'New message',
    tag: 'mail:thread',
    url: '/personal/#/email/work?thread=t-1',
    unreadCount: 7,
  }
  const message = phonePushMessage({ payload, subject: 'https://host.example:8443' })
  assert.equal(message.url, payload.url)
  assert.equal(message.web_push, 8030)
  assert.equal(
    message.notification.navigate,
    'https://host.example:8443/personal/#/email/work?thread=t-1',
  )
  assert.equal(message.notification.app_badge, '7')
  assert.equal(
    phonePushMessage({
      payload: { ...payload, unreadCount: 0 },
      subject: 'https://host.example',
    }).notification.app_badge,
    '0',
  )
  assert.equal(
    phonePushMessage({
      payload: { ...payload, url: '//other.example/' },
      subject: 'https://host.example',
    }).notification.navigate,
    'https://host.example/',
  )
  assert.equal(message.notification.icon, 'https://host.example:8443/icon-192.png')
  assert.equal(
    phonePushMessage({
      payload: { ...payload, icon: '/email-logo.png' },
      subject: 'https://host.example',
    }).notification.icon,
    'https://host.example/email-logo.png',
  )
})

test('pushes go only to known push services over https', () => {
  const allowed = (endpoint: string) => isAllowedPushEndpoint({ endpoint }).allowed
  assert.ok(allowed('https://web.push.apple.com/abc'))
  assert.ok(allowed('https://fcm.googleapis.com/fcm/send/abc'))
  assert.ok(allowed('https://updates.push.services.mozilla.com/wpush/v2/abc'))
  assert.ok(allowed('https://wns2-par02p.notify.windows.com/w/?token=abc'))
  assert.ok(!allowed('http://web.push.apple.com/abc'))
  assert.ok(!allowed('https://web.push.apple.com:8443/abc'))
  assert.ok(!allowed('https://user:pass@web.push.apple.com/abc'))
  assert.ok(!allowed('https://web.push.apple.com.evil.example/abc'))
  assert.ok(!allowed('https://127.0.0.1/abc'))
  assert.ok(!allowed('not a url'))
})

test('a device keeps its push subscription until it is cleared or revoked', () => {
  const devices = createPhoneDevices({ file: join(temporary(), 'devices.json') })
  const { device } = devices.add({ name: 'iPhone' })
  assert.deepEqual(devices.pushTargets().targets, [])
  assert.equal(devices.setPush({ id: device.id, subscription }).saved, true)
  assert.equal(devices.list().devices[0]?.push, true)
  assert.deepEqual(devices.pushTargets().targets, [{ id: device.id, subscription }])
  devices.setPush({ id: device.id, subscription: null })
  assert.deepEqual(devices.pushTargets().targets, [])
  devices.setPush({ id: device.id, subscription })
  devices.revoke({ id: device.id })
  assert.deepEqual(devices.pushTargets().targets, [])
  assert.equal(devices.setPush({ id: 'missing', subscription }).saved, false)
})

test('the VAPID key pair is created once, privately, and reused', () => {
  const file = join(temporary(), '.agent-center', 'phone-push-keys.json')
  const first = readPhonePushKeys({ file }).keys
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(readPhonePushKeys({ file }).keys, first)
  assert.match(first.publicKey, /^[A-Za-z0-9_-]{80,}$/)
})

const conversation = (patch: Partial<PushConversation>): PushConversation => ({
  id: 'c-1',
  title: 'Fix the build',
  lastActivityAt: '2026-12-16T10:00:00.000Z',
  ...patch,
})

test('the first poll is a baseline, and a turn that ends notifies once', () => {
  const baseline = detectPushEvents({
    previous: null,
    conversations: [conversation({})],
    attention: [
      {
        conversationId: 'c-1',
        approval: { id: 'a-1', title: 'Run npm test' },
        question: null,
      },
    ],
  })
  assert.deepEqual(baseline.events, [])

  const working = detectPushEvents({
    previous: baseline.next,
    conversations: [
      conversation({ workingSince: 'x', lastActivityAt: '2026-12-16T10:01:00.000Z' }),
    ],
    attention: [],
  })
  assert.deepEqual(working.events, [], 'a working turn does not notify')

  const finished = detectPushEvents({
    previous: working.next,
    conversations: [conversation({ lastActivityAt: '2026-12-16T10:02:00.000Z' })],
    attention: [],
  })
  assert.deepEqual(finished.events, [
    { kind: 'finished', conversationId: 'c-1', title: 'Fix the build' },
  ])
  assert.deepEqual(
    detectPushEvents({
      previous: finished.next,
      conversations: [conversation({ lastActivityAt: '2026-12-16T10:02:00.000Z' })],
      attention: [],
    }).events,
    [],
    'the same turn never notifies twice',
  )

  const failed = detectPushEvents({
    previous: finished.next,
    conversations: [
      conversation({
        lastActivityAt: '2026-12-16T10:03:00.000Z',
        lastError: 'Out of tokens',
      }),
      conversation({ id: 'c-2', archivedAt: 'x', lastActivityAt: 'y' }),
    ],
    attention: [],
  })
  assert.deepEqual(failed.events, [
    {
      kind: 'failed',
      conversationId: 'c-1',
      title: 'Fix the build',
      detail: 'Out of tokens',
    },
  ])
})

test('a new approval or question notifies, and a waiting one does not repeat', () => {
  const waiting: PushAttention[] = [
    {
      conversationId: 'c-1',
      approval: { id: 'a-1', title: 'Run npm test' },
      question: null,
    },
  ]
  const baseline = detectPushEvents({
    previous: null,
    conversations: [conversation({})],
    attention: [],
  })
  const asked = detectPushEvents({
    previous: baseline.next,
    conversations: [conversation({})],
    attention: waiting,
  })
  assert.deepEqual(asked.events, [
    {
      kind: 'approval',
      conversationId: 'c-1',
      title: 'Fix the build',
      detail: 'Run npm test',
    },
  ])
  assert.deepEqual(
    detectPushEvents({
      previous: asked.next,
      conversations: [conversation({})],
      attention: waiting,
    }).events,
    [],
  )
  const question = detectPushEvents({
    previous: asked.next,
    conversations: [conversation({})],
    attention: [
      {
        conversationId: 'c-1',
        approval: null,
        question: { id: 'q-1', text: 'Which branch?' },
      },
    ],
  })
  assert.deepEqual(question.events, [
    {
      kind: 'question',
      conversationId: 'c-1',
      title: 'Fix the build',
      detail: 'Which branch?',
    },
  ])
})

test('notification text names the conversation and project and stays short', () => {
  const text = pushNotificationText({
    event: { kind: 'finished', conversationId: 'c-1', title: 'Fix the build' },
    projectName: 'agent-center',
    lastAgentText: `Done.\n\n${'x'.repeat(400)}`,
  })
  assert.equal(text.title, 'Fix the build · agent-center')
  assert.ok(text.body.startsWith('Done. x'))
  assert.equal(text.body.length, 300)
  assert.equal(
    pushNotificationText({
      event: {
        kind: 'approval',
        conversationId: 'c-1',
        title: 'T',
        detail: 'Run npm test',
      },
      projectName: 'p',
    }).body,
    'Needs your approval: Run npm test',
  )
})

test('the watcher reads nothing without subscribers, and pushes after its baseline', async () => {
  let reads = 0
  let activity = '2026-12-16T10:00:00.000Z'
  let targets: { id: string; subscription: typeof subscription }[] = []
  let present = false
  const sent: PhonePushPayload[] = []
  const forgotten: string[] = []
  const watcher = createPhonePushWatcher({
    projects: () => [
      { name: 'Repo', path: '/repo', available: true },
      { name: 'Gone', path: '/gone', available: false },
    ],
    readConversations: async (directory) => {
      reads += 1
      assert.equal(directory, '/repo')
      return [conversation({ lastActivityAt: activity })]
    },
    readAttention: async () => {
      throw new Error('no supervisor')
    },
    readLastAgentText: async () => 'All tests pass.',
    targets: () => targets,
    send: async (target, payload) => {
      sent.push(payload)
      return { gone: target.id === 'stale' }
    },
    forget: (id) => forgotten.push(id),
    shouldNotify: () => !present,
    reportError: (error) => {
      throw error
    },
  })
  await watcher.tick()
  assert.equal(reads, 0)

  targets = [
    { id: 'phone', subscription },
    { id: 'stale', subscription },
  ]
  await watcher.tick()
  activity = '2026-12-16T10:05:00.000Z'
  present = true
  await watcher.tick()
  assert.equal(sent.length, 0, 'nothing is pushed while the person is at the Mac')

  activity = '2026-12-16T10:06:00.000Z'
  present = false
  await watcher.tick()
  const projectId = phoneProjectId({ directory: '/repo' }).id
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0], {
    title: 'Fix the build · Repo',
    body: 'All tests pass.',
    url: `/p/${projectId}/#/?conversation=c-1`,
    tag: `${projectId}:c-1`,
  })
  assert.deepEqual(forgotten, ['stale'])
})

test('attention reports only running conversations that wait for the person', async () => {
  const states: Record<string, unknown> = {
    idle: { approval: null, question: null },
    approval: {
      approval: { id: 'a-1', title: 'Edit package.json', requestId: 1, kind: 'file' },
      question: null,
    },
    question: {
      approval: null,
      question: { id: 'q-1', questions: [{ question: 'Which branch?' }] },
    },
  }
  const { conversations } = await conversationAttention({
    activeConversationIds: ['idle', 'approval', 'question', 'broken'],
    conversations: {
      inspect: (async ({ conversationId }: { conversationId: string }) => {
        if (!(conversationId in states)) throw new Error('missing')
        return states[conversationId]
      }) as never,
    },
  })
  assert.deepEqual(conversations, [
    {
      conversationId: 'approval',
      approval: { id: 'a-1', title: 'Edit package.json' },
      question: null,
    },
    {
      conversationId: 'question',
      approval: null,
      question: { id: 'q-1', text: 'Which branch?' },
    },
  ])
})

test('a feature agent asking for the person notifies and opens its chat', () => {
  const baseline = detectPushEvents({ previous: null, conversations: [], attention: [] })
  const attention: PushAttention[] = [
    {
      conversationId: 'agent-1a2b',
      feature: {
        featureId: 'checkout-flow',
        agentId: 'agent-1a2b',
        agentName: 'Builder',
      },
      approval: { id: 'a-1', title: 'Run npm test' },
      question: null,
    },
  ]
  const asked = detectPushEvents({
    previous: baseline.next,
    conversations: [],
    attention,
  })
  assert.deepEqual(asked.events, [
    {
      kind: 'approval',
      conversationId: 'agent-1a2b',
      title: 'Builder',
      feature: { featureId: 'checkout-flow', agentId: 'agent-1a2b' },
      detail: 'Run npm test',
    },
  ])
  assert.deepEqual(
    detectPushEvents({ previous: asked.next, conversations: [], attention }).events,
    [],
  )
  assert.deepEqual(
    pushRoute({
      projectId: 'p1',
      feature: { featureId: 'checkout-flow', agentId: 'agent-1a2b' },
    }),
    {
      url: '/p/p1/#/?agentFeature=checkout-flow&agent=agent-1a2b',
      tag: 'p1:checkout-flow:agent-1a2b',
    },
  )
  assert.deepEqual(
    pushRoute({ projectId: 'p1', feature: { featureId: 'checkout-flow' } }),
    {
      url: '/p/p1/#/?agentFeature=checkout-flow',
      tag: 'p1:checkout-flow',
    },
  )
})

test('attention includes running feature agents that wait for the person', async () => {
  const { conversations } = await conversationAttention({
    activeConversationIds: [],
    conversations: { inspect: (async () => ({})) as never },
    activeFeatureAgents: [
      { featureId: 'checkout-flow', agentId: 'agent-1' },
      { featureId: 'checkout-flow', agentId: 'agent-2' },
    ],
    features: {
      inspectFeature: (async ({ agentId }: { agentId: string }) =>
        agentId === 'agent-1'
          ? {
              agent: { name: 'Builder' },
              approval: null,
              question: { id: 'q-1', questions: [{ question: 'Which API?' }] },
            }
          : { approval: null, question: null }) as never,
    },
  })
  assert.deepEqual(conversations, [
    {
      conversationId: 'agent-1',
      feature: { featureId: 'checkout-flow', agentId: 'agent-1', agentName: 'Builder' },
      approval: null,
      question: { id: 'q-1', text: 'Which API?' },
    },
  ])
})

test('desktop feature notifications reach the phone with a link to the feature', async () => {
  const sent: PhonePushPayload[] = []
  let present = false
  const watcher = createPhonePushWatcher({
    projects: () => [],
    readConversations: async () => [],
    readAttention: async () => [],
    readLastAgentText: async () => undefined,
    targets: () => [{ id: 'phone', subscription }],
    send: async (_target, payload) => {
      sent.push(payload)
      return { gone: false }
    },
    forget: () => undefined,
    shouldNotify: () => !present,
    reportError: (error) => {
      throw error
    },
  })
  const item = {
    projectPath: '/repo',
    projectName: 'Repo',
    title: 'Builder finished',
    body: 'All tasks verified.',
    featureId: 'checkout-flow',
    agentId: 'agent-1',
  }
  present = true
  await watcher.announce([item])
  assert.equal(sent.length, 0, 'nothing is pushed while the person is at the Mac')
  present = false
  await watcher.announce([item, { ...item, agentId: undefined, title: 'Ready to merge' }])
  const projectId = phoneProjectId({ directory: '/repo' }).id
  assert.deepEqual(sent, [
    {
      title: 'Builder finished · Repo',
      body: 'All tasks verified.',
      url: `/p/${projectId}/#/?agentFeature=checkout-flow&agent=agent-1`,
      tag: `${projectId}:checkout-flow:agent-1`,
    },
    {
      title: 'Ready to merge · Repo',
      body: 'All tasks verified.',
      url: `/p/${projectId}/#/?agentFeature=checkout-flow`,
      tag: `${projectId}:checkout-flow`,
    },
  ])
})

test('a paired phone saves and clears its subscription through the gateway', async () => {
  const root = temporary()
  mkdirSync(join(root, 'phone'))
  writeFileSync(join(root, 'phone', 'phone.html'), '<!doctype html>')
  const devicesFile = join(root, 'devices.json')
  const devices = createPhoneDevices({ file: devicesFile })
  const pairing = createPhonePairing()
  const gateway = createPhoneGateway({
    port: 0,
    staticDirectory: join(root, 'phone'),
    devices,
    pairing,
    projects: () => [],
    serverFor: async () => ({ url: 'http://127.0.0.1:1' }),
    pushPublicKey: () => 'public-key',
    reportError: () => undefined,
  })
  await gateway.listen()
  const base = `http://127.0.0.1:${gateway.port()}`
  const json = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
  try {
    assert.equal((await fetch(`${base}/gateway/push`)).status, 401)
    const paired = await fetch(`${base}/gateway/pair`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ code: pairing.issue().code, name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    assert.deepEqual(
      await (await fetch(`${base}/gateway/push`, { headers: { cookie } })).json(),
      {
        publicKey: 'public-key',
        subscribed: false,
      },
    )
    const elsewhere = await fetch(`${base}/gateway/push`, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({
        subscription: { ...subscription, endpoint: 'https://127.0.0.1/x' },
      }),
    })
    assert.equal(elsewhere.status, 400)
    const saved = await fetch(`${base}/gateway/push`, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ subscription }),
    })
    assert.equal(saved.status, 200)
    assert.match(readFileSync(devicesFile, 'utf8'), /web\.push\.apple\.com/)
    assert.equal(devices.pushTargets().targets.length, 1)
    const crossSite = await fetch(`${base}/gateway/push`, {
      method: 'DELETE',
      headers: { cookie, 'Sec-Fetch-Site': 'cross-site' },
    })
    assert.equal(crossSite.status, 403)
    const cleared = await fetch(`${base}/gateway/push`, {
      method: 'DELETE',
      headers: { cookie, 'Sec-Fetch-Site': 'same-origin' },
    })
    assert.equal(cleared.status, 200)
    assert.equal(devices.pushTargets().targets.length, 0)
  } finally {
    await gateway.close()
  }
})

test('a phone with the PWA open suppresses its own pushes until hidden or expired', async () => {
  const root = temporary()
  mkdirSync(join(root, 'phone'))
  writeFileSync(join(root, 'phone', 'phone.html'), '<!doctype html>')
  const devices = createPhoneDevices({ file: join(root, 'devices.json') })
  const pairing = createPhonePairing()
  let now = 10_000
  const gateway = createPhoneGateway({
    port: 0,
    staticDirectory: join(root, 'phone'),
    devices,
    pairing,
    projects: () => [],
    serverFor: async () => ({ url: 'http://127.0.0.1:1' }),
    pushPublicKey: () => 'public-key',
    now: () => now,
    reportError: () => undefined,
  })
  await gateway.listen()
  const base = `http://127.0.0.1:${gateway.port()}`
  const json = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
  try {
    const paired = await fetch(`${base}/gateway/pair`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ code: pairing.issue().code, name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const deviceId = devices.list().devices[0]?.id ?? ''
    assert.equal(gateway.isDeviceActive({ id: deviceId }).active, false)

    const opened = await fetch(`${base}/gateway/presence`, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ active: true }),
    })
    assert.equal(opened.status, 200)
    assert.equal(gateway.isDeviceActive({ id: deviceId }).active, true)

    // Stays active within TTL, expires afterwards if no heartbeat arrives.
    now += PHONE_PRESENCE_TTL_MS + 1
    assert.equal(gateway.isDeviceActive({ id: deviceId }).active, false)

    // Explicit inactive clears presence immediately.
    await fetch(`${base}/gateway/presence`, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ active: true }),
    })
    assert.equal(gateway.isDeviceActive({ id: deviceId }).active, true)
    await fetch(`${base}/gateway/presence`, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ active: false }),
    })
    assert.equal(gateway.isDeviceActive({ id: deviceId }).active, false)
  } finally {
    await gateway.close()
  }
})

test('watcher skips pushing to an active phone without replaying once it closes', async () => {
  const sent: { targetId: string; payload: PhonePushPayload }[] = []
  let active = true
  let activity = '2026-04-16T00:00:00.000Z'
  const watcher = createPhonePushWatcher({
    projects: () => [{ name: 'App', path: '/app', available: true }],
    readConversations: async () => [conversation({ lastActivityAt: activity })],
    readAttention: async () => [],
    readLastAgentText: async () => 'All fixed',
    targets: () => [
      { id: 'phone-open', subscription },
      { id: 'phone-locked', subscription },
    ],
    send: async (target, payload) => {
      sent.push({ targetId: target.id, payload })
      return { gone: false }
    },
    forget: () => undefined,
    shouldNotify: () => true,
    shouldNotifyTarget: (id) => !(id === 'phone-open' && active),
    reportError: (error) => {
      throw error
    },
  })
  // Baseline tick
  await watcher.tick()
  assert.equal(sent.length, 0)

  // Turn finishes while phone-open is open: only phone-locked gets notified.
  activity = '2026-04-16T00:01:00.000Z'
  await watcher.tick()
  assert.deepEqual(
    sent.map((entry) => entry.targetId),
    ['phone-locked'],
  )

  // Phone closes: the previous turn is NOT replayed.
  active = false
  await watcher.tick()
  assert.equal(sent.length, 1)

  // Announce also respects per-device active suppression.
  active = true
  await watcher.announce([
    {
      projectPath: '/app',
      projectName: 'App',
      title: 'Feature ready',
      featureId: 'f-1',
    },
  ])
  assert.deepEqual(
    sent.map((entry) => entry.targetId),
    ['phone-locked', 'phone-locked'],
  )
})

test('email notifications route to email thread and conversation-activity is not double-pushed', async () => {
  const sent: PhonePushPayload[] = []
  const watcher = createPhonePushWatcher({
    projects: () => [],
    readConversations: async () => [],
    readAttention: async () => [],
    readLastAgentText: async () => undefined,
    targets: () => [{ id: 'phone', subscription }],
    send: async (_target, payload) => {
      sent.push(payload)
      return { gone: false }
    },
    forget: () => undefined,
    shouldNotify: () => true,
    reportError: (error) => {
      throw error
    },
  })
  await watcher.announce([
    {
      kind: 'email',
      projectPath: '__email__',
      projectName: 'me@example.com',
      title: 'Design review',
      body: 'Alice — Looks good',
      featureId: '',
      emailAccountId: 'acct-1',
      emailThreadId: 'thr-99',
    },
    {
      kind: 'conversation-activity',
      projectPath: '/repo',
      projectName: 'Repo',
      title: 'Fix build finished its turn',
      body: 'Done.',
      featureId: '',
      conversationId: 'c-1',
    },
  ])
  assert.deepEqual(sent, [
    {
      title: 'Design review · me@example.com',
      body: 'Alice — Looks good',
      url: '/personal/#/email/acct-1?thread=thr-99',
      tag: 'email:acct-1:thr-99',
      icon: '/email-logo.png',
    },
  ])
})

test('gateway serves the unified host notification inbox and syncs read and archive', async () => {
  const root = temporary()
  mkdirSync(join(root, 'phone'))
  writeFileSync(join(root, 'phone', 'phone.html'), '<!doctype html>')
  const devices = createPhoneDevices({ file: join(root, 'devices.json') })
  const pairing = createPhonePairing()
  const readCalls: ({ projectPath: string; id: string }[] | undefined)[] = []
  const listRefreshes: unknown[] = []
  const archiveCalls: {
    archived: boolean
    items?: { projectPath: string; id: string }[]
  }[] = []
  const gateway = createPhoneGateway({
    port: 0,
    staticDirectory: join(root, 'phone'),
    devices,
    pairing,
    projects: () => [{ name: 'Repo', path: '/repo', available: true }],
    serverFor: async () => ({ url: 'http://127.0.0.1:1' }),
    pushPublicKey: () => 'public-key',
    notifications: {
      list: async (options) => {
        listRefreshes.push(options.refresh)
        return {
          unreadCount: 2,
          errors: [],
          notifications: [
            {
              id: 'n-conv',
              kind: 'conversation-activity',
              featureId: '',
              conversationId: 'c-7',
              title: 'Refactor finished its turn',
              body: 'All green.',
              dedupeKey: 'k1',
              createdAt: '2026-12-19T10:00:00.000Z',
              projectName: 'Repo',
              projectPath: '/repo',
            },
            {
              id: 'email:acct-1:thr-2',
              kind: 'email',
              featureId: '',
              title: 'Hello',
              dedupeKey: 'k2',
              createdAt: '2026-12-19T09:00:00.000Z',
              emailAccountId: 'acct-1',
              emailThreadId: 'thr-2',
              emailAccountLabel: 'me@example.com',
              projectName: 'me@example.com',
              projectPath: '__email__',
            },
          ],
        }
      },
      markRead: async (options) => {
        readCalls.push(options.items)
      },
      archive: async (options) => {
        archiveCalls.push(options)
      },
    },
    reportError: () => undefined,
  })
  await gateway.listen()
  const base = `http://127.0.0.1:${gateway.port()}`
  const json = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
  try {
    const paired = await fetch(`${base}/gateway/pair`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ code: pairing.issue().code, name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const listRes = await fetch(`${base}/gateway/notifications`, {
      headers: { cookie },
    })
    assert.equal(listRes.status, 200)
    const payload = (await listRes.json()) as {
      unreadCount: number
      notifications: { id: string; sourceId: string; url: string }[]
    }
    const projectId = phoneProjectId({ directory: '/repo' }).id
    assert.equal(payload.unreadCount, 2)
    assert.deepEqual(
      payload.notifications.map((n) => [n.id, n.sourceId, n.url]),
      [
        ['n-conv', projectId, `/p/${projectId}/#/?conversation=c-7`],
        ['email:acct-1:thr-2', 'email', '/personal/#/email/acct-1?thread=thr-2'],
      ],
    )
    for (const refresh of ['activity', '1'])
      await fetch(`${base}/gateway/notifications?refresh=${refresh}`, {
        headers: { cookie },
      })
    assert.deepEqual(listRefreshes, [false, 'background', true])
    const readRes = await fetch(`${base}/gateway/notifications/read`, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ items: [{ sourceId: projectId, id: 'n-conv' }] }),
    })
    assert.equal(readRes.status, 200)
    assert.deepEqual(readCalls, [[{ projectPath: '/repo', id: 'n-conv' }]])

    const archiveRes = await fetch(`${base}/gateway/notifications/archive`, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({
        archived: true,
        items: [{ sourceId: 'email', id: 'email:acct-1:thr-2' }],
      }),
    })
    assert.equal(archiveRes.status, 200)
    assert.deepEqual(archiveCalls, [
      { archived: true, items: [{ projectPath: '__email__', id: 'email:acct-1:thr-2' }] },
    ])
  } finally {
    await gateway.close()
  }
})
