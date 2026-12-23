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
} from '../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'
import {
  legacyPhonePageUrl,
  phonePageUrl,
} from '../src/modules/phoneAccess/core/phoneUrls/phoneUrls'
import { phoneCapabilities } from '../src/modules/phoneAccess/core/phoneCapabilities/phoneCapabilities'
import { createPhoneDevices } from '../src/modules/phoneAccess/server/phoneDevices/phoneDevices'
import {
  createPhonePairing,
  PAIRING_LIFETIME_MS,
} from '../src/modules/phoneAccess/server/phonePairing/phonePairing'
import { phoneProjectId } from '../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'
import { gatewayApiBase, gatewayScope } from '../src/utils/host/host/gatewayScope'

const temporary = (): string => mkdtempSync(join(tmpdir(), 'ac-phone-'))

test('the phone may call every project API route except host-only ones', () => {
  const allowed = (method: string, pathname: string) =>
    isPhoneApiRequestAllowed({ method, pathname }).allowed
  const agent = '/api/features/checkout-flow/chat-agents/agent-1a2b'
  for (const [method, path] of [
    ['GET', '/api/agent-conversations'],
    ['get', '/api/agent-conversations/abc-123'],
    ['POST', '/api/agent-conversations/abc-123/messages'],
    ['DELETE', '/api/agent-conversations/abc-123'],
    ['POST', '/api/agent-conversations/abc-123/model'],
    ['POST', '/api/agent-types'],
    ['GET', '/api/features/checkout-flow'],
    ['POST', '/api/features/checkout-flow/approve'],
    ['POST', '/api/features/checkout-flow/section-approve'],
    ['DELETE', agent],
    ['GET', `${agent}/source-control`],
    ['GET', '/api/project/files'],
    ['POST', '/api/project/config'],
    ['POST', '/api/source-control/commit'],
    ['GET', '/api/workspace/terminal'],
    ['POST', '/api/agent-models/provider-key'],
    ['DELETE', '/api/hq/page'],
    ['GET', '/api/hq/analytics'],
    ['POST', '/api/content/publishing'],
    ['GET', '/api/desktop/previews'],
    ['GET', '/api/email/accounts'],
  ])
    assert.ok(allowed(method, path), `${method} ${path}`)
  for (const [method, path] of [
    ['POST', '/api/desktop/shutdown'],
    ['POST', '/api/jobs/scheduled-runs'],
    ['POST', '/api/recipes/scheduled-runs'],
    ['GET', '/api/features/../project/files/tasks'],
    ['GET', '/api/agent-conversations/abc/attachments/../../x'],
    ['GET', '/api/%2e%2e/secrets'],
    ['GET', '/api/a%2fb'],
    ['GET', '/api//x'],
    ['GET', '/api'],
    ['GET', '/gateway/projects'],
    ['GET', '/other/api/x'],
    ['TRACE', '/api/health'],
    ['CONNECT', '/api/health'],
  ])
    assert.ok(!allowed(method, path), `${method} ${path}`)
})

test('personal phone routes are open to the same extent as project routes', () => {
  for (const [method, pathname] of [
    ['GET', '/api/email/threads/thread_123/messages/msg_9/attachments/0'],
    ['POST', '/api/email/accounts'],
    ['DELETE', '/api/email/accounts/gmail-work'],
    ['POST', '/api/jobs/new'],
    ['POST', '/api/jobs/scheduled-runs'],
    ['GET', '/api/email/threads/t/messages/m/attachments/../x'],
  ])
    assert.equal(
      isPersonalPhoneApiRequestAllowed({ method, pathname }).allowed,
      isPhoneApiRequestAllowed({ method, pathname }).allowed,
      `${method} ${pathname}`,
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
    // A phone still running a previous build can ask for a removed lazy chunk.
    const staleChunk = await fetch(`${gateway.base}/assets/PreviewWorkspace-old.js`)
    assert.equal(staleChunk.status, 404)
    assert.equal(staleChunk.headers.get('content-type'), 'text/plain; charset=utf-8')
    assert.equal(staleChunk.headers.get('cache-control'), 'no-store')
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

test('a paired phone reaches project routes, but not host-only ones or with its cookie', async () => {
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

    const files = await fetch(
      `${gateway.base}/p/${gateway.projectId}/api/project/files`,
      {
        headers: {
          cookie,
          'X-Agent-Center-Host': 'forged',
          'X-Agent-Center-Publishing': 'forged',
        },
      },
    )
    assert.equal(files.status, 200)
    assert.equal(
      gateway.seen.at(-1)?.headers['x-agent-center-host'],
      undefined,
      'the phone can never present a host token',
    )
    assert.equal(gateway.seen.at(-1)?.headers['x-agent-center-publishing'], undefined)
    const count = gateway.seen.length
    for (const [method, path] of [
      ['POST', `/p/${gateway.projectId}/api/desktop/shutdown`],
      ['POST', `/p/${gateway.projectId}/api/recipes/scheduled-runs`],
      ['POST', '/personal/api/jobs/scheduled-runs'],
    ]) {
      const refused = await fetch(`${gateway.base}${path}`, {
        method,
        headers: { ...sameOrigin, cookie },
      })
      assert.equal(refused.status, 403, `${method} ${path}`)
      assert.equal(
        ((await refused.json()) as { error?: { code?: string } }).error?.code,
        'MAC_ONLY',
        'the UI recognizes the refusal and shows its Mac-only notice',
      )
    }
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
