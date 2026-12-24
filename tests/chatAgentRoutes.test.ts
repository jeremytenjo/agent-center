import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'

import {
  createFeatureAgent,
  listFeatureAgents,
} from '../src/core/agents/featureAgents/featureAgents'
import { importProviderModel } from '../src/core/agents/agentModelSettings/agentModelSettings'
import { chatAgentRoutes } from '../src/server/api/routes/featureAgentRoutes/chatAgentRoutes/chatAgentRoutes'
import {
  dispatchRoutes,
  type RouteContext,
} from '../src/server/api/routeContext/routeContext'
import { sendError, sendJson } from '../src/server/api/http/http'
import { createTempRepository } from './helpers/fixtures'

type Call = { method: string; props: Record<string, unknown> }

/**
 * Serves only the chat agent route table over HTTP, against a temporary
 * repository, with the agent runner and previews replaced by recorders. A
 * request no route answers gets a 404 marked `unhandled`.
 */
async function startChatAgentServer() {
  const fixture = await createTempRepository()
  const calls: Call[] = []
  const record =
    (method: string, result: unknown) =>
    async (props: Record<string, unknown>): Promise<unknown> => {
      calls.push({ method, props })
      return result
    }
  const runner = {
    inspectFeature: record('inspectFeature', { inspected: true }),
    deleteAgent: record('deleteAgent', { deleted: true }),
    setModel: record('setModel', { modelSet: true }),
    sendFeature: record('sendFeature', { sent: true }),
  }
  const previews = {
    stop: (props: Record<string, unknown>) =>
      calls.push({ method: 'stopPreview', props }),
  }
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const context = {
      request,
      response,
      url,
      options: { root: fixture.root },
      runner,
      previews,
    } as unknown as RouteContext
    dispatchRoutes({ routes: chatAgentRoutes, context })
      .then(({ handled }) => {
        if (!handled) sendJson({ response, status: 404, body: { unhandled: true } })
      })
      .catch((error: unknown) => sendError({ response, error }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const base = `http://127.0.0.1:${port}/api/features/${fixture.featureId}/chat-agents`
  const call = async (props: { path: string; method?: string; body?: unknown }) => {
    const response = await fetch(base + props.path, {
      method: props.method ?? 'POST',
      ...(props.body === undefined
        ? {}
        : {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(props.body),
          }),
    })
    // Test assertions read whatever fields a route returns.
    // oxlint-disable-next-line typescript/no-explicit-any
    return { status: response.status, body: (await response.json()) as any }
  }
  const created = await createFeatureAgent({
    root: fixture.root,
    featureId: fixture.featureId,
    input: { name: 'Route agent' },
  })
  const agentId = created.activeAgentId
  const agents = () =>
    listFeatureAgents({ root: fixture.root, featureId: fixture.featureId })
  return {
    fixture,
    calls,
    call,
    agentId,
    agents,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await fixture.cleanup()
    },
  }
}

test('chat agent routes refuse an agent the feature does not have', async () => {
  const server = await startChatAgentServer()
  try {
    const { status, body } = await server.call({ path: '/agent-missing', method: 'GET' })
    assert.equal(status, 400)
    assert.equal(body.error.message, 'The selected agent no longer exists.')
    assert.deepEqual(server.calls, [])
  } finally {
    await server.close()
  }
})

test('reading an agent or its conversation inspects it through the runner', async () => {
  const server = await startChatAgentServer()
  try {
    for (const path of [`/${server.agentId}`, `/${server.agentId}/conversation`]) {
      const { status, body } = await server.call({ path, method: 'GET' })
      assert.equal(status, 200)
      assert.deepEqual(body, { inspected: true })
    }
    assert.deepEqual(
      server.calls.map((call) => call.props),
      [
        { featureId: server.fixture.featureId, agentId: server.agentId },
        { featureId: server.fixture.featureId, agentId: server.agentId },
      ],
    )
  } finally {
    await server.close()
  }
})

test('renaming checks the name and saves it', async () => {
  const server = await startChatAgentServer()
  try {
    const empty = await server.call({ path: `/${server.agentId}`, body: { name: '  ' } })
    assert.equal(empty.status, 400)
    assert.equal(empty.body.error.message, 'Provide a valid agent name.')
    const extra = await server.call({
      path: `/${server.agentId}`,
      body: { name: 'Renamed', goal: 'not allowed' },
    })
    assert.equal(extra.status, 400)
    const renamed = await server.call({
      path: `/${server.agentId}`,
      body: { name: '  Renamed agent  ' },
    })
    assert.equal(renamed.status, 200)
    const listed = await server.agents()
    assert.equal(
      listed.agents.find((agent) => agent.id === server.agentId)?.name,
      'Renamed agent',
    )
  } finally {
    await server.close()
  }
})

test('switching the active agent and inbox actions update the feature agents', async () => {
  const server = await startChatAgentServer()
  try {
    const second = await createFeatureAgent({
      root: server.fixture.root,
      featureId: server.fixture.featureId,
      input: { name: 'Second agent' },
    })
    assert.equal(second.activeAgentId === server.agentId, false)
    const active = await server.call({ path: `/${server.agentId}/active`, body: {} })
    assert.equal(active.status, 200)
    assert.equal(active.body.activeAgentId, server.agentId)

    const pinned = await server.call({
      path: `/${server.agentId}/inbox`,
      body: { action: 'pin' },
    })
    assert.equal(pinned.status, 200)
    const pinnedAgent = pinned.body.agents.find(
      (agent: { id: string }) => agent.id === server.agentId,
    )
    assert.ok(pinnedAgent.pinnedAt)

    const archived = await server.call({
      path: `/${server.agentId}/inbox`,
      body: { action: 'archive' },
    })
    assert.ok(
      archived.body.agents.find((agent: { id: string }) => agent.id === server.agentId)
        .archivedAt,
    )
    const restored = await server.call({
      path: `/${server.agentId}/inbox`,
      body: { action: 'unarchive' },
    })
    assert.equal(
      restored.body.agents.find((agent: { id: string }) => agent.id === server.agentId)
        .archivedAt,
      undefined,
    )

    const invalid = await server.call({
      path: `/${server.agentId}/inbox`,
      body: { action: 'delete' },
    })
    assert.equal(invalid.status, 400)
    assert.equal(invalid.body.error.message, 'Provide a valid inbox action.')
  } finally {
    await server.close()
  }
})

test('effort changes only to a level the agent model supports', async () => {
  const server = await startChatAgentServer()
  try {
    const unsupported = await server.call({
      path: `/${server.agentId}/effort`,
      body: { effort: 'extreme' },
    })
    assert.equal(unsupported.status, 400)
    assert.match(unsupported.body.error.message, /supports .*effort\./)
    const changed = await server.call({
      path: `/${server.agentId}/effort`,
      body: { effort: 'high' },
    })
    assert.equal(changed.status, 200)
    const listed = await server.agents()
    assert.equal(
      listed.agents.find((agent) => agent.id === server.agentId)?.reasoningEffort,
      'high',
    )
  } finally {
    await server.close()
  }
})

test('the model changes only to an enabled model', async () => {
  const server = await startChatAgentServer()
  try {
    const unknown = await server.call({
      path: `/${server.agentId}/model`,
      body: { model: 'no-such-model' },
    })
    assert.equal(unknown.status, 400)
    assert.equal(
      unknown.body.error.message,
      'Choose an enabled model from Agent Center settings.',
    )
    assert.deepEqual(server.calls, [])

    await importProviderModel({
      root: server.fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
    })
    const changed = await server.call({
      path: `/${server.agentId}/model`,
      body: { model: 'gpt-6.1-terra' },
    })
    assert.equal(changed.status, 200)
    assert.deepEqual(server.calls, [
      {
        method: 'setModel',
        props: {
          featureId: server.fixture.featureId,
          agentId: server.agentId,
          modelId: 'gpt-6.1-terra',
        },
      },
    ])
  } finally {
    await server.close()
  }
})

test('messages need text or attachments and an enabled model', async () => {
  const server = await startChatAgentServer()
  try {
    const empty = await server.call({
      path: `/${server.agentId}/messages`,
      body: { message: '   ' },
    })
    assert.equal(empty.status, 400)
    assert.equal(
      empty.body.error.message,
      'Provide a message or attachments within the size limit.',
    )
    const badModel = await server.call({
      path: `/${server.agentId}/messages`,
      body: { message: 'Hello', model: 'no-such-model' },
    })
    assert.equal(badModel.status, 400)
    assert.deepEqual(server.calls, [])

    const sent = await server.call({
      path: `/${server.agentId}/messages`,
      body: {
        message: '  Ship it  ',
        attachments: [{ name: 'notes.txt', data: 'aGVsbG8=' }],
      },
    })
    assert.equal(sent.status, 200)
    assert.deepEqual(sent.body, { sent: true })
    assert.deepEqual(server.calls, [
      {
        method: 'sendFeature',
        props: {
          featureId: server.fixture.featureId,
          agentId: server.agentId,
          message: 'Ship it',
          attachments: [{ name: 'notes.txt', data: 'aGVsbG8=' }],
          model: undefined,
        },
      },
    ])
  } finally {
    await server.close()
  }
})

test('deleting an agent stops its preview, and other methods fall through', async () => {
  const server = await startChatAgentServer()
  try {
    const deleted = await server.call({ path: `/${server.agentId}`, method: 'DELETE' })
    assert.equal(deleted.status, 200)
    assert.deepEqual(deleted.body, { deleted: true })
    assert.deepEqual(
      server.calls.map((call) => call.method),
      ['deleteAgent', 'stopPreview'],
    )
    assert.deepEqual(server.calls[1].props, {
      key: `feature:${server.fixture.featureId}:${server.agentId}`,
    })

    const patched = await server.call({
      path: `/${server.agentId}/model`,
      method: 'PATCH',
      body: {},
    })
    assert.equal(patched.status, 404)
    assert.deepEqual(patched.body, { unhandled: true })
  } finally {
    await server.close()
  }
})
