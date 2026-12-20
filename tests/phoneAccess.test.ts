import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createHeadlessServers } from '../desktop/headlessServers/headlessServers'
import { createPhoneGateway } from '../desktop/phoneGateway/createPhoneGateway/createPhoneGateway'
import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
  phoneCapabilities,
} from '../src/modules/phoneAccess/core'
import {
  createPhoneDevices,
  createPhonePairing,
  PAIRING_LIFETIME_MS,
  phoneProjectId,
} from '../src/modules/phoneAccess/server'
import { parsePhoneRoute } from '../src/modules/phoneAccess/ui/phoneRoute/phoneRoute'

const temporary = (): string => mkdtempSync(join(tmpdir(), 'ac-phone-'))

test('the phone may call conversation and feature-agent routes and nothing else', () => {
  const allowed = (method: string, pathname: string) =>
    isPhoneApiRequestAllowed({ method, pathname }).allowed
  assert.ok(allowed('GET', '/api/agent-conversations'))
  assert.ok(allowed('POST', '/api/agent-conversations'))
  assert.ok(allowed('get', '/api/agent-conversations/abc-123'))
  assert.ok(allowed('POST', '/api/agent-conversations/abc-123/messages'))
  assert.ok(allowed('POST', '/api/agent-conversations/abc-123/stop'))
  assert.ok(allowed('POST', '/api/agent-conversations/abc-123/approvals/tool%3A1'))
  assert.ok(allowed('POST', '/api/agent-conversations/abc-123/questions/q-1'))
  assert.ok(allowed('GET', '/api/agent-types'))
  assert.ok(!allowed('DELETE', '/api/agent-conversations/abc-123'))
  assert.ok(!allowed('POST', '/api/agent-conversations/abc-123/model'))
  assert.ok(!allowed('POST', '/api/agent-types'))
  assert.ok(!allowed('GET', '/api/project/files'))
  assert.ok(!allowed('POST', '/api/project/config'))
  const agent = '/api/features/checkout-flow/chat-agents/agent-1a2b'
  assert.ok(allowed('GET', '/api/features'))
  assert.ok(allowed('GET', '/api/features/checkout-flow/tasks'))
  assert.ok(allowed('GET', '/api/features/checkout-flow/chat-agents'))
  assert.ok(allowed('GET', `${agent}/conversation`))
  for (const action of ['messages', 'stop', 'inbox', 'questions/q-1', 'approvals/a-1'])
    assert.ok(allowed('POST', `${agent}/${action}`), action)
  assert.ok(!allowed('GET', '/api/features/checkout-flow'))
  assert.ok(!allowed('POST', '/api/features/checkout-flow/approve'))
  assert.ok(!allowed('POST', '/api/features/checkout-flow/section-approve'))
  assert.ok(!allowed('POST', '/api/features/checkout-flow/chat-agents'))
  assert.ok(!allowed('DELETE', agent))
  assert.ok(!allowed('POST', `${agent}/model`))
  assert.ok(!allowed('GET', `${agent}/image`))
  assert.ok(!allowed('GET', `${agent}/source-control`))
  assert.ok(!allowed('GET', '/api/features/../project/files/tasks'))
  assert.ok(!allowed('POST', '/api/desktop/shutdown'))
  assert.ok(!allowed('GET', '/api/agent-conversations/../project/files'))
  assert.ok(!allowed('GET', '/api/agent-conversations/abc/attachments/../../x'))
})

test('the phone may read and save HQ pages, but not analytics, keys or deletes', () => {
  const allowed = (method: string, pathname: string) =>
    isPhoneApiRequestAllowed({ method, pathname }).allowed
  assert.ok(allowed('GET', '/api/hq/pages'))
  assert.ok(allowed('POST', '/api/hq/pages'))
  assert.ok(allowed('GET', '/api/hq/entries'))
  assert.ok(allowed('GET', '/api/hq/page'))
  assert.ok(allowed('POST', '/api/hq/page'))
  assert.ok(!allowed('DELETE', '/api/hq/page'))
  assert.ok(!allowed('POST', '/api/hq/page/image'))
  assert.ok(!allowed('POST', '/api/hq/pages/order'))
  assert.ok(!allowed('GET', '/api/hq/analytics'))
  assert.ok(!allowed('POST', '/api/hq/analytics/key'))
  assert.ok(!allowed('POST', '/api/hq/analytics/settings'))
  assert.ok(!allowed('GET', '/api/hq/charts/errors-by-day/data'))
  assert.ok(!allowed('POST', '/api/hq/query'))
  assert.ok(!allowed('GET', '/api/project/media'))
})

test('personal phone routes allow email reading, replying, sending, and thread agents only', () => {
  const allowed = (method: string, pathname: string) =>
    isPersonalPhoneApiRequestAllowed({ method, pathname }).allowed
  assert.ok(allowed('GET', '/api/email/accounts'))
  assert.ok(allowed('GET', '/api/email/threads'))
  assert.ok(allowed('GET', '/api/email/threads/thread_123'))
  assert.ok(allowed('GET', '/api/email/threads/thread_123/messages/msg_9/attachments/0'))
  assert.equal(
    isPhoneApiRequestAllowed({
      method: 'GET',
      pathname: '/api/email/threads/thread_123/messages/msg_9/attachments/0',
    }).allowed,
    false,
  )
  assert.equal(allowed('GET', '/api/email/threads/t/messages/m/attachments/../x'), false)
  assert.ok(allowed('POST', '/api/email/threads/thread_123/reply'))
  assert.ok(allowed('POST', '/api/email/threads/thread_123/archive'))
  assert.ok(allowed('POST', '/api/email/threads/thread_123/unarchive'))
  assert.ok(allowed('POST', '/api/email/threads/thread_123/labels'))
  assert.ok(allowed('POST', '/api/email/threads/thread_123/conversation'))
  assert.ok(allowed('POST', '/api/email/send'))
  assert.ok(allowed('GET', '/api/email/contacts'))
  assert.ok(allowed('POST', '/api/email/agent-search'))
  assert.ok(!allowed('GET', '/api/email/agent-search'))
  assert.ok(!allowed('POST', '/api/email/contacts'))
  assert.ok(!allowed('POST', '/api/email/accounts'))
  assert.ok(!allowed('DELETE', '/api/email/accounts/gmail-work'))
  assert.ok(allowed('POST', '/api/email/threads/thread_123/trash'))
  assert.ok(allowed('POST', '/api/email/threads/thread_123/untrash'))
  assert.ok(
    !isPhoneApiRequestAllowed({ method: 'GET', pathname: '/api/email/accounts' }).allowed,
  )
  assert.ok(
    !isPhoneApiRequestAllowed({ method: 'POST', pathname: '/api/email/send' }).allowed,
  )
  assert.ok(
    !isPhoneApiRequestAllowed({ method: 'GET', pathname: '/api/email/contacts' }).allowed,
  )
  assert.ok(
    !isPhoneApiRequestAllowed({ method: 'POST', pathname: '/api/email/agent-search' })
      .allowed,
  )
})

test('a paired device is stored by token hash and can be revoked', () => {
  const file = join(temporary(), '.agent-center', 'phone-devices.json')
  const devices = createPhoneDevices({ file })
  const { device, token } = devices.add({ name: 'iPhone' })
  const stored = readFileSync(file, 'utf8')
  assert.ok(!stored.includes(token), 'the token itself is never written')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(devices.verify({ token }).device?.id, device.id)
  assert.ok(devices.verify({ token }).device?.lastSeenAt)
  assert.equal(devices.verify({ token: `${token}x` }).device, null)
  assert.equal(devices.verify({ token: undefined }).device, null)
  assert.deepEqual(
    devices.list().devices.map((item) => item.name),
    ['iPhone'],
  )
  assert.equal(devices.revoke({ id: device.id }).revoked, true)
  assert.equal(devices.verify({ token }).device, null)
  assert.equal(devices.revoke({ id: device.id }).revoked, false)
})

test('a pairing code works once, expires, and is replaced by the next one', () => {
  let now = 1_000
  const pairing = createPhonePairing({ now: () => now })
  const first = pairing.issue()
  const second = pairing.issue()
  assert.equal(pairing.redeem({ code: first.code }).redeemed, false)
  assert.equal(pairing.redeem({ code: second.code }).redeemed, true)
  assert.equal(pairing.redeem({ code: second.code }).redeemed, false)
  const third = pairing.issue()
  now += PAIRING_LIFETIME_MS + 1
  assert.equal(pairing.redeem({ code: third.code }).redeemed, false)
  assert.equal(pairing.redeem({ code: 42 }).redeemed, false)
})

test('phone routes parse from the hash', () => {
  assert.deepEqual(parsePhoneRoute('#/').route, { name: 'projects' })
  assert.deepEqual(parsePhoneRoute('#/email').route, { name: 'email' })
  assert.deepEqual(parsePhoneRoute('#/email/compose').route, { name: 'emailCompose' })
  assert.deepEqual(parsePhoneRoute('#/email/compose/gmail-work').route, {
    name: 'emailCompose',
    accountId: 'gmail-work',
  })
  assert.deepEqual(parsePhoneRoute('#/email/gmail-work/thread_123').route, {
    name: 'emailThread',
    accountId: 'gmail-work',
    threadId: 'thread_123',
  })
  assert.deepEqual(
    parsePhoneRoute('#/email/gmail-work/thread_123/agent/email-0123456789abcdef').route,
    {
      name: 'emailAgent',
      accountId: 'gmail-work',
      threadId: 'thread_123',
      conversationId: 'email-0123456789abcdef',
    },
  )
  assert.deepEqual(parsePhoneRoute('#/settings').route, { name: 'settings' })
  assert.deepEqual(parsePhoneRoute('#/pair/abc_DEF-1').route, {
    name: 'pair',
    code: 'abc_DEF-1',
  })
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef').route, {
    name: 'project',
    projectId: '0123456789abcdef',
    tab: 'conversations',
  })
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef/features').route, {
    name: 'project',
    projectId: '0123456789abcdef',
    tab: 'features',
  })
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef/f/checkout-flow').route, {
    name: 'feature',
    projectId: '0123456789abcdef',
    featureId: 'checkout-flow',
  })
  assert.deepEqual(
    parsePhoneRoute('#/p/0123456789abcdef/f/checkout-flow/a/agent-1a2b').route,
    {
      name: 'featureAgent',
      projectId: '0123456789abcdef',
      featureId: 'checkout-flow',
      agentId: 'agent-1a2b',
    },
  )
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef/f/Bad_Id').route, {
    name: 'project',
    projectId: '0123456789abcdef',
    tab: 'conversations',
  })
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef/c/conv-1').route, {
    name: 'conversation',
    projectId: '0123456789abcdef',
    conversationId: 'conv-1',
  })
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef/hq').route, {
    name: 'project',
    projectId: '0123456789abcdef',
    tab: 'hq',
  })
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef/hq/roadmap/q1').route, {
    name: 'hqPage',
    projectId: '0123456789abcdef',
    pageId: 'roadmap/q1',
  })
  assert.deepEqual(parsePhoneRoute('#/p/0123456789abcdef/hq/../x').route, {
    name: 'project',
    projectId: '0123456789abcdef',
    tab: 'hq',
  })
  assert.deepEqual(parsePhoneRoute('#/p/not-a-project').route, { name: 'projects' })
})

test('windowless servers start once, stay up while used, and stop when idle', async () => {
  let now = 0
  let starts = 0
  let stops = 0
  let agents = false
  const servers = createHeadlessServers({
    now: () => now,
    agentsRunning: () => agents,
    start: async () => {
      starts += 1
      return {
        url: `http://127.0.0.1:${4000 + starts}`,
        stop: async () => {
          stops += 1
        },
        exited: () => false,
      }
    },
  })
  const [a, b] = await Promise.all([servers.urlFor('/p'), servers.urlFor('/p')])
  assert.equal(a.url, b.url)
  assert.equal(starts, 1)
  const release = servers.holdStream('/p')
  now += 60 * 60_000
  assert.deepEqual((await servers.sweep()).stopped, [], 'an open stream keeps it')
  release()
  now += 60 * 60_000
  agents = true
  assert.deepEqual((await servers.sweep()).stopped, [], 'a running agent keeps it')
  agents = false
  assert.deepEqual((await servers.sweep()).stopped, ['/p'])
  assert.equal(stops, 1)
  await servers.urlFor('/p')
  assert.equal(starts, 2)
  await servers.stopAll()
  assert.equal(stops, 2)
})

type Seen = { method?: string; url?: string; headers: IncomingHttpHeaders }

async function startGateway(): Promise<{
  base: string
  seen: Seen[]
  issue: () => string
  close: () => Promise<void>
  projectId: string
}> {
  const root = temporary()
  const staticDirectory = join(root, 'phone')
  mkdirSync(join(staticDirectory, 'assets'), { recursive: true })
  writeFileSync(
    join(staticDirectory, 'phone.html'),
    '<!doctype html><title>phone</title>',
  )
  writeFileSync(
    join(staticDirectory, 'assets', 'pdf.worker.min-test.mjs'),
    'export default {}',
  )
  writeFileSync(join(root, 'secret.txt'), 'secret')
  const seen: Seen[] = []
  const project: Server = createServer((request, response) => {
    seen.push({ method: request.method, url: request.url, headers: request.headers })
    response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'x=1' })
    response.end(JSON.stringify({ ok: true }))
  })
  await new Promise<void>((resolve) => project.listen(0, '127.0.0.1', resolve))
  const projectUrl = `http://127.0.0.1:${(project.address() as AddressInfo).port}`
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
    projectLogo: async () =>
      `data:image/png;base64,${Buffer.from('png').toString('base64')}`,
    reportError: () => undefined,
  })
  await gateway.listen()
  return {
    base: `http://127.0.0.1:${gateway.port()}`,
    seen,
    issue: () => pairing.issue().code,
    projectId: phoneProjectId({ directory }).id,
    close: async () => {
      await gateway.close()
      await new Promise<void>((resolve) => project.close(() => resolve()))
    },
  }
}

const sameOrigin = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }

test('the gateway refuses everything but the app shell until the phone pairs', async () => {
  const gateway = await startGateway()
  try {
    const page = await fetch(`${gateway.base}/`)
    assert.equal(page.status, 200)
    assert.match(await page.text(), /phone/)
    assert.match(
      page.headers.get('content-security-policy') ?? '',
      /frame-ancestors 'none'/,
    )
    // Email bodies render in srcdoc frames that inherit this policy, so remote
    // images must be allowed there; scripts and connections stay same-origin.
    const policy = page.headers.get('content-security-policy') ?? ''
    assert.match(policy, /img-src [^;]*https:/)
    assert.match(policy, /media-src [^;]*blob:/)
    assert.match(policy, /script-src 'self';/)
    assert.match(policy, /connect-src 'self';/)
    const worker = await fetch(`${gateway.base}/assets/pdf.worker.min-test.mjs?v=2`)
    assert.equal(worker.status, 200)
    assert.equal(worker.headers.get('content-type'), 'text/javascript; charset=utf-8')
    const traversal = await fetch(`${gateway.base}/..%2Fsecret.txt`)
    assert.doesNotMatch(await traversal.text(), /secret/)
    assert.equal((await fetch(`${gateway.base}/gateway/projects`)).status, 401)
    assert.equal(
      (await fetch(`${gateway.base}/p/${gateway.projectId}/api/agent-conversations`))
        .status,
      401,
    )
    assert.deepEqual(await (await fetch(`${gateway.base}/gateway/session`)).json(), {
      paired: false,
    })
    assert.equal(gateway.seen.length, 0)
  } finally {
    await gateway.close()
  }
})

test('the gateway reports capabilities only to a paired phone', async () => {
  const gateway = await startGateway()
  try {
    assert.equal((await fetch(`${gateway.base}/gateway/capabilities`)).status, 401)
    const paired = await fetch(`${gateway.base}/gateway/pair`, {
      method: 'POST',
      headers: sameOrigin,
      body: JSON.stringify({ code: gateway.issue(), name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0]!
    const response = await fetch(`${gateway.base}/gateway/capabilities`, {
      headers: { cookie },
    })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), phoneCapabilities())
    assert.equal(gateway.seen.length, 0, 'answered by the gateway, not a project server')
  } finally {
    await gateway.close()
  }
})

test('pairing needs a same-origin request and a valid code, and sets a strict cookie', async () => {
  const gateway = await startGateway()
  try {
    const code = gateway.issue()
    const crossSite = await fetch(`${gateway.base}/gateway/pair`, {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name: 'iPhone' }),
    })
    assert.equal(crossSite.status, 403)
    const wrong = await fetch(`${gateway.base}/gateway/pair`, {
      method: 'POST',
      headers: sameOrigin,
      body: JSON.stringify({ code: 'nope', name: 'iPhone' }),
    })
    assert.equal(wrong.status, 401)
    const paired = await fetch(`${gateway.base}/gateway/pair`, {
      method: 'POST',
      headers: sameOrigin,
      body: JSON.stringify({ code, name: 'iPhone' }),
    })
    assert.equal(paired.status, 200)
    const cookie = paired.headers.get('set-cookie') ?? ''
    assert.match(cookie, /^ac_phone=[A-Za-z0-9_-]+;/)
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /Secure/)
    assert.match(cookie, /SameSite=Strict/)
    const reused = await fetch(`${gateway.base}/gateway/pair`, {
      method: 'POST',
      headers: sameOrigin,
      body: JSON.stringify({ code, name: 'Other' }),
    })
    assert.equal(reused.status, 401, 'a code pairs one phone')
  } finally {
    await gateway.close()
  }
})

test('a paired phone loads a project logo as an image, and only once paired', async () => {
  const gateway = await startGateway()
  try {
    const logoPath = `/gateway/projects/${gateway.projectId}/logo`
    assert.equal((await fetch(`${gateway.base}${logoPath}`)).status, 401)
    const paired = await fetch(`${gateway.base}/gateway/pair`, {
      method: 'POST',
      headers: sameOrigin,
      body: JSON.stringify({ code: gateway.issue(), name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0]
    const logo = await fetch(`${gateway.base}${logoPath}`, { headers: { cookie } })
    assert.equal(logo.status, 200)
    assert.equal(logo.headers.get('content-type'), 'image/png')
    assert.match(logo.headers.get('content-security-policy') ?? '', /default-src 'none'/)
    assert.equal(await logo.text(), 'png')
    const unknown = await fetch(
      `${gateway.base}/gateway/projects/0000000000000000/logo`,
      {
        headers: { cookie },
      },
    )
    assert.equal(unknown.status, 404)
    assert.equal(gateway.seen.length, 0, 'logos never reach a project server')
  } finally {
    await gateway.close()
  }
})

test('a paired phone reaches allowed project routes only, without its cookie', async () => {
  const gateway = await startGateway()
  try {
    const paired = await fetch(`${gateway.base}/gateway/pair`, {
      method: 'POST',
      headers: sameOrigin,
      body: JSON.stringify({ code: gateway.issue(), name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0]
    const projects = await fetch(`${gateway.base}/gateway/projects`, {
      headers: { cookie },
    })
    assert.deepEqual(await projects.json(), {
      projects: [{ id: gateway.projectId, name: 'Repo', available: true }],
    })

    const list = await fetch(
      `${gateway.base}/p/${gateway.projectId}/api/agent-conversations?x=1`,
      {
        headers: {
          cookie,
          'X-Ac-Provider-Scope': 'global',
          'X-Forwarded-For': '1.2.3.4',
        },
      },
    )
    assert.equal(list.status, 200)
    assert.equal(
      list.headers.get('set-cookie'),
      null,
      'project cookies never reach the phone',
    )
    const forwarded = gateway.seen.at(-1)
    assert.equal(forwarded?.url, '/api/agent-conversations?x=1')
    assert.equal(forwarded?.headers.cookie, undefined)
    assert.equal(forwarded?.headers.origin, undefined)
    assert.equal(forwarded?.headers['x-ac-provider-scope'], undefined)
    assert.equal(forwarded?.headers['x-forwarded-for'], undefined)

    const send = await fetch(
      `${gateway.base}/p/${gateway.projectId}/api/agent-conversations/c-1/messages`,
      {
        method: 'POST',
        headers: { ...sameOrigin, cookie },
        body: JSON.stringify({ message: 'hi' }),
      },
    )
    assert.equal(send.status, 200)
    assert.equal(gateway.seen.at(-1)?.method, 'POST')

    const count = gateway.seen.length
    const files = await fetch(
      `${gateway.base}/p/${gateway.projectId}/api/project/files`,
      {
        headers: { cookie },
      },
    )
    assert.equal(files.status, 403)
    const crossSite = await fetch(
      `${gateway.base}/p/${gateway.projectId}/api/agent-conversations/c-1/stop`,
      { method: 'POST', headers: { cookie, 'Sec-Fetch-Site': 'same-site' } },
    )
    assert.equal(crossSite.status, 403)
    const unknown = await fetch(`${gateway.base}/p/ffffffffffffffff/api/agent-types`, {
      headers: { cookie },
    })
    assert.equal(unknown.status, 404)
    assert.equal(gateway.seen.length, count, 'refused requests never reach the project')
  } finally {
    await gateway.close()
  }
})
