import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { MANAGER_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'
import { createTempRepository } from './helpers/fixtures'

// The desktop host passes this secret to the server and removes it from the
// environment before any agent starts; the module reads it once on import.
const hostToken = 'test-host-token-0123456789abcdef'
process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN = hostToken
const { agentCenterApiPlugin } = await import('../src/server/agentCenterApi')
assert.equal(process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN, undefined)

type ApiResult = { status: number; body: any }

const call = async (props: {
  url: string
  method?: string
  body?: unknown
  headers?: Record<string, string>
}): Promise<ApiResult> => {
  const response = await fetch(props.url, {
    method: props.method ?? (props.body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', ...props.headers },
    ...(props.body === undefined ? {} : { body: JSON.stringify(props.body) }),
  })
  return { status: response.status, body: await response.json() }
}

/** A mutation from the desktop host, which holds the host token. */
const host = (props: { url: string; method?: string; body?: unknown }) =>
  call({ ...props, headers: { 'x-agent-center-host': hostToken } })

async function withServer(props: { root: string; run: (base: string) => Promise<void> }) {
  const server = await createServer({
    configFile: false,
    root: props.root,
    plugins: [agentCenterApiPlugin({ root: props.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('No port.')
  try {
    await props.run(`http://127.0.0.1:${address.port}`)
  } finally {
    await server.close()
  }
}

test('initiative and handoff endpoints require the desktop host and enforce Manager origin', async () => {
  const fixture = await createTempRepository()
  try {
    const manager = await createAgentConversation({
      root: fixture.root,
      input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Plan' },
    })
    const task = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'task' },
    })
    await withServer({
      root: fixture.root,
      run: async (base) => {
        // Agents can reach the local API, so a body naming a real Manager is not
        // proof of anything: every mutation needs the host token.
        const forged = await call({
          url: `${base}/api/initiatives`,
          body: {
            managerConversationId: manager.id,
            title: 'Forged',
            objective: 'Forged.',
            scope: { scope: 'Forged.' },
          },
        })
        assert.equal(forged.status, 403)
        assert.match(forged.body.error.message, /desktop host/)

        const notManager = await host({
          url: `${base}/api/initiatives`,
          body: {
            managerConversationId: task.id,
            title: 'Nope',
            objective: 'Nope.',
            scope: { scope: 'Nope.' },
          },
        })
        assert.equal(notManager.status, 400)
        assert.match(notManager.body.error.message, /built-in Manager type/)

        const invalid = await host({
          url: `${base}/api/initiatives`,
          body: { title: '' },
        })
        assert.equal(invalid.status, 400)

        const created = await host({
          url: `${base}/api/initiatives`,
          body: {
            managerConversationId: manager.id,
            title: 'Speed up',
            objective: 'Faster dashboard.',
            scope: { scope: 'Queries only.', requirements: ['Add indexes'] },
          },
        })
        assert.equal(created.status, 201, JSON.stringify(created.body))
        const id = created.body.initiative.id
        assert.equal(created.body.initiative.status, 'draft')

        const requested = await host({
          url: `${base}/api/initiatives/${id}/authorization-request`,
          body: { expectedScopeVersion: 1 },
        })
        assert.equal(requested.status, 200)
        assert.equal(requested.body.initiative.status, 'awaiting_authorization')

        // A confirmHuman flag and a name are not enough: agents can send those too.
        const authorizeBody = {
          confirmHuman: true,
          authorizedBy: 'Jordan',
          expectedScopeVersion: 1,
        }
        const untrusted = await call({
          url: `${base}/api/initiatives/${id}/authorize`,
          body: authorizeBody,
        })
        assert.equal(untrusted.status, 403)
        const wrongToken = await call({
          url: `${base}/api/initiatives/${id}/authorize`,
          body: authorizeBody,
          headers: { 'x-agent-center-host': 'guess' },
        })
        assert.equal(wrongToken.status, 403)
        const authorized = await call({
          url: `${base}/api/initiatives/${id}/authorize`,
          body: authorizeBody,
          headers: { 'x-agent-center-host': hostToken },
        })
        assert.equal(authorized.status, 200)
        assert.equal(authorized.body.authorization.scopeVersion, 1)
        assert.equal(authorized.body.authorization.authorizedBy.trusted, true)

        const handoff = await host({
          url: `${base}/api/handoffs`,
          body: {
            initiativeId: id,
            title: 'Index events',
            objective: 'Index the table.',
            revision: { objective: 'Index.', instructions: 'Add the index.' },
          },
        })
        assert.equal(handoff.status, 201)
        const handoffId = handoff.body.handoff.id

        const toManager = await host({
          url: `${base}/api/handoffs/${handoffId}/destination`,
          body: { conversationId: manager.id, expectedConversationId: null },
        })
        assert.equal(toManager.status, 400)
        const assigned = await host({
          url: `${base}/api/handoffs/${handoffId}/destination`,
          body: { conversationId: task.id, expectedConversationId: null },
        })
        assert.equal(assigned.status, 200)
        assert.equal(assigned.body.handoff.status, 'ready')

        // Two concurrent revisions from the same view: exactly one wins.
        const revise = () =>
          host({
            url: `${base}/api/handoffs/${handoffId}/revisions`,
            body: {
              expectedRevision: 1,
              objective: 'Index.',
              instructions: 'Add the index and measure.',
            },
          })
        const results = await Promise.all([revise(), revise()])
        assert.deepEqual(results.map((result) => result.status).sort(), [201, 409])

        const listed = await call({
          url: `${base}/api/handoffs?initiativeId=${id}&status=ready&limit=10`,
        })
        assert.equal(listed.status, 200)
        assert.equal(listed.body.handoffs.length, 1)
        const badFilter = await call({ url: `${base}/api/handoffs?status=done` })
        assert.equal(badFilter.status, 400)

        const details = await call({ url: `${base}/api/handoffs/${handoffId}` })
        assert.equal(details.body.revisions.length, 2)
        assert.equal(details.body.runs.length, 0)
        const history = await call({ url: `${base}/api/handoffs/${handoffId}/history` })
        assert.ok(
          history.body.events.some(
            (event: { type: string }) => event.type === 'destination_assigned',
          ),
        )

        // Even restrictive human actions come through the host.
        const pauseUntrusted = await call({
          url: `${base}/api/initiatives/${id}/pause`,
          body: { confirmHuman: true, actedBy: 'Jordan' },
        })
        assert.equal(pauseUntrusted.status, 403)
        const paused = await host({
          url: `${base}/api/initiatives/${id}/pause`,
          body: { confirmHuman: true, actedBy: 'Jordan' },
        })
        assert.equal(paused.status, 200)
        assert.equal(paused.body.initiative.status, 'paused')
        const resumeUntrusted = await call({
          url: `${base}/api/initiatives/${id}/resume`,
          body: { confirmHuman: true, actedBy: 'Jordan' },
        })
        assert.equal(resumeUntrusted.status, 403)
        const resumed = await call({
          url: `${base}/api/initiatives/${id}/resume`,
          body: { confirmHuman: true, actedBy: 'Jordan' },
          headers: { 'x-agent-center-host': hostToken },
        })
        assert.equal(resumed.body.initiative.status, 'authorized')

        // No arbitrary status mutation or execution endpoint exists.
        const status = await host({
          url: `${base}/api/handoffs/${handoffId}`,
          method: 'PATCH',
          body: { status: 'accepted' },
        })
        assert.equal(status.status, 404)
        const dispatch = await host({
          url: `${base}/api/handoffs/${handoffId}/dispatch`,
          body: {},
        })
        assert.equal(dispatch.status, 404)

        const cancelled = await host({
          url: `${base}/api/handoffs/${handoffId}/cancel`,
          body: { confirmHuman: true, actedBy: 'Jordan', reason: 'Not needed.' },
        })
        assert.equal(cancelled.body.handoff.status, 'cancelled')

        const initiatives = await call({
          url: `${base}/api/initiatives?managerConversationId=${manager.id}`,
        })
        assert.equal(initiatives.body.initiatives.length, 1)
        const missing = await call({
          url: `${base}/api/initiatives/00000000-0000-4000-8000-000000000000`,
        })
        assert.equal(missing.status, 404)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})
