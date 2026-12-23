import assert from 'node:assert/strict'
import test from 'node:test'

import { createPersonalAssistantAsk } from '../desktop/personalAssistantAsk/personalAssistantAsk'
import { hqProjectId } from '../src/modules/hq/core/hqProjectId/hqProjectId'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../src/schemas/agentType.schema'

function fakeServer() {
  const requests: { url: string; body: unknown }[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
    return Response.json({ conversation: { id: 'pa-1' } }, { status: 201 })
  }) as typeof fetch
  return { requests, fetch: fetchImpl }
}

test('HQ asks start a Personal Assistant conversation about the asking project', async () => {
  const server = fakeServer()
  let notified = 0
  const ask = createPersonalAssistantAsk({
    openProjects: async () => 'http://127.0.0.1:9',
    notify: () => {
      notified += 1
    },
    fetch: server.fetch,
  })
  const started = await ask.start({
    projectPath: '/tmp/projects/shop',
    ask: { pageId: 'roadmap/q1', pageTitle: 'Q1 goals' },
  })
  assert.deepEqual(started, { conversationId: 'pa-1' })
  assert.equal(notified, 1)
  assert.deepEqual(server.requests, [
    {
      url: 'http://127.0.0.1:9/api/agent-conversations',
      body: {
        typeId: PERSONAL_ASSISTANT_TYPE_ID,
        title: 'shop · Q1 goals',
        subject: {
          kind: 'hq',
          projectId: hqProjectId({ path: '/tmp/projects/shop' }).id,
          pageId: 'roadmap/q1',
        },
      },
    },
  ])
  // The Projects window takes it once.
  assert.equal(ask.takePending(), 'pa-1')
  assert.equal(ask.takePending(), null)
})

test('an HQ ask cannot name a project, a path or a bad page id', async () => {
  const server = fakeServer()
  const ask = createPersonalAssistantAsk({
    openProjects: async () => 'http://127.0.0.1:9',
    notify: () => undefined,
    fetch: server.fetch,
  })
  await assert.rejects(ask.start({ projectPath: '/tmp/a', ask: { projectId: 'x' } }))
  await assert.rejects(ask.start({ projectPath: '/tmp/a', ask: { pageId: '../etc' } }))
  assert.equal(server.requests.length, 0)
})
