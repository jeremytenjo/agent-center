import assert from 'node:assert/strict'
import test from 'node:test'

import {
  hasHostCapability,
  readHostCapabilities,
  resetHostCapabilities,
} from '../src/lib/host/hostCapabilities'
import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
  phoneCapabilities,
  phoneCapabilityProbes,
} from '../src/modules/phoneAccess/core'
import {
  allHostCapabilities,
  hostCapabilityIds,
} from '../src/schemas/hostCapabilities.schema'
import { apiRoutes } from '../src/server/api/apiRoutes/apiRoutes'

test('phone capabilities follow the gateway allowlist and keep desktop-only areas off', () => {
  assert.deepEqual(phoneCapabilities(), {
    project: [
      'conversations.read',
      'conversations.reply',
      'conversations.start',
      'conversations.rename',
      'features.read',
      'featureAgents.reply',
      'hq.read',
      'hq.write',
    ],
    personal: [
      'conversations.read',
      'conversations.reply',
      'conversations.start',
      'conversations.rename',
      'features.read',
      'featureAgents.reply',
      'hq.read',
      'hq.write',
      'email.read',
      'email.write',
      'jobs.read',
      'jobs.run',
    ],
  })
})

test('every capability probe is a request the API serves, and the allowlist agrees with it', () => {
  for (const id of hostCapabilityIds) {
    const probes = phoneCapabilityProbes[id]
    assert.ok(probes.length > 0, `${id} has no probe`)
    for (const probe of probes) {
      const served = apiRoutes.some((route) => {
        if (route.method && route.method !== probe.method) return false
        if (route.path instanceof RegExp) return route.path.test(probe.pathname)
        return (typeof route.path === 'string' ? [route.path] : route.path).includes(
          probe.pathname,
        )
      })
      assert.ok(served, `${probe.method} ${probe.pathname} (${id}) matches no API route`)
    }
  }
  const granted = phoneCapabilities()
  for (const id of hostCapabilityIds) {
    const project = phoneCapabilityProbes[id].every(
      (probe) => isPhoneApiRequestAllowed(probe).allowed,
    )
    const personal = phoneCapabilityProbes[id].every(
      (probe) => isPersonalPhoneApiRequestAllowed(probe).allowed,
    )
    assert.equal(granted.project.includes(id), project, id)
    assert.equal(granted.personal.includes(id), personal, id)
  }
})

async function withHost<T>(props: {
  desktop?: boolean
  respond?: () => Response | Promise<Response>
  run: () => Promise<T>
}): Promise<{ value: T; requests: string[] }> {
  const target = globalThis as { window?: unknown; fetch: typeof fetch }
  const originalWindow = target.window
  const originalFetch = target.fetch
  const requests: string[] = []
  target.window = props.desktop ? { agentCenterDesktop: { isMac: true } } : {}
  target.fetch = (async (input: RequestInfo | URL) => {
    requests.push(String(input))
    if (!props.respond) throw new Error('offline')
    return props.respond()
  }) as typeof fetch
  resetHostCapabilities()
  try {
    return { value: await props.run(), requests }
  } finally {
    target.window = originalWindow
    target.fetch = originalFetch
    resetHostCapabilities()
  }
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

test('the desktop app has every capability without asking the gateway', async () => {
  const { value, requests } = await withHost({ desktop: true, run: readHostCapabilities })
  assert.deepEqual(value, allHostCapabilities)
  assert.deepEqual(requests, [])
})

test('behind the phone gateway the UI offers only what the gateway reports', async () => {
  const { value, requests } = await withHost({
    respond: () => json(200, phoneCapabilities()),
    run: async () => {
      await readHostCapabilities()
      return readHostCapabilities()
    },
  })
  assert.deepEqual(value, phoneCapabilities())
  assert.deepEqual(requests, ['/gateway/capabilities'], 'the answer is cached')
  assert.ok(
    hasHostCapability({ capabilities: value, scope: 'project', capability: 'hq.write' }),
  )
  assert.ok(
    !hasHostCapability({
      capabilities: value,
      scope: 'project',
      capability: 'email.read',
    }),
  )
})

test('an unpaired phone and an unreachable gateway offer nothing', async () => {
  const unpaired = await withHost({
    respond: () => json(401, { error: { message: 'Pair this phone first.' } }),
    run: readHostCapabilities,
  })
  assert.deepEqual(unpaired.value, { project: [], personal: [] })
  const offline = await withHost({ run: readHostCapabilities })
  assert.deepEqual(offline.value, { project: [], personal: [] })
})

test('a browser on a project server, with no gateway in front, has every capability', async () => {
  const { value } = await withHost({
    respond: () =>
      new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }),
    run: readHostCapabilities,
  })
  assert.deepEqual(value, allHostCapabilities)
})
