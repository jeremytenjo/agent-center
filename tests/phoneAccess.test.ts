import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type Server,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createHeadlessServers } from '../desktop/headlessServers/headlessServers'
import { createPhoneGateway } from '../desktop/phoneGateway/createPhoneGateway/createPhoneGateway'
import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
  legacyPhonePageUrl,
  phoneCapabilities,
  phonePageUrl,
} from '../src/modules/phoneAccess/core'
import {
  createPhoneDevices,
  createPhonePairing,
  PAIRING_LIFETIME_MS,
  phoneProjectId,
} from '../src/modules/phoneAccess/server'
import { gatewayApiBase, gatewayScope } from '../src/lib/host/gatewayScope'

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
  assert.ok(allowed('POST', '/api/agent-conversations/abc-123/title'))
  assert.ok(allowed('GET', '/api/notifications'))
  for (const action of ['sync', 'read', 'archive'])
    assert.ok(allowed('POST', `/api/notifications/${action}`))
  assert.ok(!allowed('DELETE', '/api/notifications'))
  assert.ok(!allowed('POST', '/api/agent-models/provider-key'))
  assert.ok(!allowed('POST', '/api/source-control/commit'))
  assert.ok(!allowed('GET', '/api/workspace/terminal'))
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

test('phone pages are the app under a project or the personal scope', () => {
  assert.equal(phonePageUrl({ kind: 'projects' }), '/personal/#/projects')
  assert.equal(phonePageUrl({ kind: 'settings' }), '/personal/#/settings')
  assert.equal(phonePageUrl({ kind: 'personal' }), '/personal/#/personal-assistant')
  assert.equal(
    phonePageUrl({ kind: 'personal', conversationId: 'c-1' }),
    '/personal/#/personal-assistant?conversation=c-1',
  )
  assert.equal(phonePageUrl({ kind: 'email' }), '/personal/#/email')
  assert.equal(
    phonePageUrl({ kind: 'email', accountId: 'work', threadId: 't-1' }),
    '/personal/#/email/work?thread=t-1',
  )
  const projectId = '0123456789abcdef'
  assert.equal(phonePageUrl({ kind: 'project', projectId }), `/p/${projectId}/#/`)
  assert.equal(
    phonePageUrl({ kind: 'project', projectId, section: 'hq' }),
    `/p/${projectId}/#/hq`,
  )
  assert.equal(
    phonePageUrl({ kind: 'conversation', projectId, conversationId: 'c-1' }),
    `/p/${projectId}/#/?conversation=c-1`,
  )
  assert.equal(
    phonePageUrl({
      kind: 'feature',
      projectId,
      featureId: 'checkout',
      agentId: 'agent-1',
    }),
    `/p/${projectId}/#/?agentFeature=checkout&agent=agent-1`,
  )
})

test('links from the old phone app open the same place in the app', () => {
  const projectId = '0123456789abcdef'
  assert.equal(legacyPhonePageUrl('#/'), '/personal/#/projects')
  assert.equal(legacyPhonePageUrl('#/settings'), '/personal/#/settings')
  assert.equal(legacyPhonePageUrl('#/personal'), '/personal/#/personal-assistant')
  assert.equal(
    legacyPhonePageUrl('#/personal/c/conv-1'),
    '/personal/#/personal-assistant?conversation=conv-1',
  )
  assert.equal(legacyPhonePageUrl('#/email'), '/personal/#/email')
  assert.equal(
    legacyPhonePageUrl('#/email/work?thread=t-1'),
    '/personal/#/email/work?thread=t-1',
  )
  assert.equal(legacyPhonePageUrl('#/email/compose/work'), '/personal/#/email')
  assert.equal(
    legacyPhonePageUrl('#/email/gmail-work/thread_123'),
    '/personal/#/email/gmail-work?thread=thread_123',
  )
  assert.equal(legacyPhonePageUrl(`#/p/${projectId}`), `/p/${projectId}/#/`)
  assert.equal(legacyPhonePageUrl(`#/p/${projectId}/hq/roadmap`), `/p/${projectId}/#/hq`)
  assert.equal(
    legacyPhonePageUrl(`#/p/${projectId}/c/conv-1`),
    `/p/${projectId}/#/?conversation=conv-1`,
  )
  assert.equal(
    legacyPhonePageUrl(`#/p/${projectId}/f/checkout-flow/a/agent-1a2b`),
    `/p/${projectId}/#/?agentFeature=checkout-flow&agent=agent-1a2b`,
  )
  assert.equal(legacyPhonePageUrl('#/p/not-a-project'), '/personal/#/projects')
})

test('the page path names the server behind the gateway', () => {
  assert.deepEqual(gatewayScope('/p/0123456789abcdef/'), {
    kind: 'project',
    projectId: '0123456789abcdef',
  })
  assert.deepEqual(gatewayScope('/personal/'), { kind: 'personal' })
  assert.equal(gatewayScope('/'), null)
  assert.equal(gatewayScope('/p/not-a-project/'), null)
  assert.equal(
    gatewayApiBase({ kind: 'project', projectId: '0123456789abcdef' }),
    '/p/0123456789abcdef',
  )
  assert.equal(gatewayApiBase({ kind: 'personal' }), '/personal')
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
    join(staticDirectory, 'index.html'),
    '<!doctype html><title>Agent Center app</title>',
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
    personalRoot: () => root,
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
    assert.match(await page.text(), /Agent Center app/)
    // A project's and the personal pages are the same app; the path names the server.
    for (const path of [`/p/${gateway.projectId}/`, '/personal/', '/personal/x/y']) {
      const scoped = await fetch(`${gateway.base}${path}`)
      assert.equal(scoped.status, 200, path)
      assert.match(await scoped.text(), /Agent Center app/)
    }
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
    assert.equal((await fetch(`${gateway.base}/personal/api/jobs`)).status, 401)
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

    const personalEmail = await fetch(`${gateway.base}/personal/api/email/accounts`, {
      headers: { cookie },
    })
    assert.equal(personalEmail.status, 200)
    const personalJobs = await fetch(
      `${gateway.base}/personal/api/jobs/daily-standup/run`,
      {
        method: 'POST',
        headers: { ...sameOrigin, cookie },
        body: '{}',
      },
    )
    assert.equal(personalJobs.status, 200)

    const count = gateway.seen.length
    const files = await fetch(
      `${gateway.base}/p/${gateway.projectId}/api/project/files`,
      {
        headers: { cookie },
      },
    )
    assert.equal(files.status, 403)
    for (const [method, path] of [
      ['DELETE', `/p/${gateway.projectId}/api/agent-conversations/c-1`],
      ['POST', `/p/${gateway.projectId}/api/features/checkout-flow/approve`],
      ['POST', '/personal/api/email/accounts'],
      ['POST', '/personal/api/jobs/scheduled-runs'],
      ['GET', `/p/${gateway.projectId}/api/email/accounts`],
    ]) {
      const refused = await fetch(`${gateway.base}${path}`, {
        method,
        headers: { ...sameOrigin, cookie },
      })
      assert.equal(refused.status, 403, `${method} ${path}`)
    }
    const terminal = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest(
        `${gateway.base}/p/${gateway.projectId}/api/workspace/terminal`,
        {
          headers: { ...sameOrigin, cookie, Connection: 'Upgrade', Upgrade: 'websocket' },
        },
        (response) => {
          response.resume()
          resolve(response.statusCode)
        },
      )
      request.on('upgrade', (_response, socket) => {
        socket.destroy()
        reject(new Error('Terminal connection must stay on the Mac.'))
      })
      request.on('error', reject)
      request.end()
    })
    assert.equal(terminal, 403)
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
