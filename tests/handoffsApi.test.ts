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

/** Collects `/api/events` messages until the stream is closed. */
async function openEvents(props: { base: string }) {
  const controller = new AbortController()
  const response = await fetch(`${props.base}/api/events`, { signal: controller.signal })
  const reader = response.body!.getReader()
  const events: any[] = []
  let buffer = ''
  const reading = (async () => {
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return
        buffer += decoder.decode(value, { stream: true })
        const frames = buffer.split('\n\n')
        buffer = frames.pop() ?? ''
        for (const frame of frames)
          if (frame.startsWith('data: ')) events.push(JSON.parse(frame.slice(6)))
      }
    } catch {
      /* Aborted. */
    }
  })()
  const waitFor = async (match: (event: any) => boolean, label: string) => {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const found = events.find(match)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error(`No ${label} event; saw ${JSON.stringify(events.map((e) => e.type))}`)
  }
  return {
    events,
    waitFor,
    close: async () => {
      controller.abort()
      await reading
    },
  }
}

test('a clarification decision is a host-only mutation; the reads it needs stay GET', async () => {
  const fixture = await createTempRepository()
  try {
    const manager = await createAgentConversation({
      root: fixture.root,
      input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Plan' },
    })
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const url = `${base}/api/handoffs/clarifications/${crypto.randomUUID()}/decision`
        const body = { confirmHuman: true, decidedBy: 'Test Human', note: 'Go ahead.' }
        assert.equal((await call({ url, body })).status, 403)
        assert.equal(
          (await call({ url, body, headers: { 'x-agent-center-host': 'wrong-token' } }))
            .status,
          403,
        )
        const trusted = await host({ url, body })
        assert.notEqual(trusted.status, 403)
        assert.ok(trusted.status >= 400, 'an unknown clarification is not decided')

        const decisions = await call({
          url: `${base}/api/handoffs/decisions?managerConversationId=${manager.id}`,
        })
        assert.equal(decisions.status, 200)
        assert.deepEqual(decisions.body.clarifications, [])
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('handoff changes reach /api/events from the API and from the runtime supervisor, once each', async () => {
  const fixture = await createTempRepository()
  try {
    const manager = await createAgentConversation({
      root: fixture.root,
      input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Plan' },
    })
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const stream = await openEvents({ base })
        try {
          await stream.waitFor((event) => event.type === 'connected', 'connected')
          // A host mutation through the API.
          const created = await host({
            url: `${base}/api/initiatives`,
            body: {
              managerConversationId: manager.id,
              title: 'Evented',
              objective: 'Tell the panel.',
              scope: { scope: 'Events.' },
            },
          })
          assert.equal(created.status, 201)
          const id = created.body.initiative.id
          const fromApi = await stream.waitFor(
            (event) => event.type === 'handoffs-changed',
            'handoffs-changed',
          )
          assert.deepEqual(fromApi.initiativeIds, [id])
          assert.deepEqual(fromApi.handoffIds, [])
          assert.equal(typeof fromApi.sequence, 'number')
          // Ids only: no titles, scopes or transcripts.
          assert.deepEqual(Object.keys(fromApi).sort(), [
            'at',
            'handoffIds',
            'initiativeIds',
            'sequence',
            'type',
          ])

          // A change made in the supervisor process: it persists, then publishes the signal file.
          const { requestInitiativeAuthorization } =
            await import('../src/modules/handoffs/core/initiatives/initiatives')
          const { publishHandoffChanges } =
            await import('../src/modules/handoffs/core/handoffChanges/handoffChanges')
          await requestInitiativeAuthorization({
            root: fixture.root,
            initiativeId: id,
            expectedScopeVersion: 1,
          })
          const published = await publishHandoffChanges({ root: fixture.root })
          assert.ok(published.change)
          const fromSupervisor = await stream.waitFor(
            (event) =>
              event.type === 'handoffs-changed' &&
              event.sequence === published.change!.sequence,
            'supervisor handoffs-changed',
          )
          assert.deepEqual(fromSupervisor.initiativeIds, [id])
          // The signal file is internal: it is not announced as a project file change.
          await new Promise((resolve) => setTimeout(resolve, 400))
          const handoffEvents = stream.events.filter(
            (event) => event.type === 'handoffs-changed',
          )
          assert.equal(
            new Set(handoffEvents.map((event) => event.sequence)).size,
            handoffEvents.length,
            'each sequence is announced once',
          )
          assert.ok(
            !stream.events.some(
              (event) =>
                event.type === 'project-files-changed' &&
                JSON.stringify(event).includes('handoffs/changes.json'),
            ),
          )

          // The read routes serve the panel without the host token.
          const overview = await call({ url: `${base}/api/handoffs/overview` })
          assert.equal(overview.status, 200)
          assert.equal(overview.body.initiatives[0].initiative.id, id)
          assert.equal(overview.body.initiatives[0].attention.kind, 'authorization')
          assert.equal(overview.body.summary.attention, 1)
          assert.equal(overview.body.conversations[manager.id].manager, true)
          const scoped = await call({
            url: `${base}/api/handoffs/overview?conversationId=${manager.id}`,
          })
          assert.equal(scoped.body.scope.relation, 'manager')
          const badFilter = await call({
            url: `${base}/api/handoffs/overview?filter=nope`,
          })
          assert.equal(badFilter.status, 400)
          const missing = await call({
            url: `${base}/api/handoffs/00000000-0000-4000-8000-000000000000`,
          })
          assert.equal(missing.status, 404)
        } finally {
          await stream.close()
        }
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('a conversation running a handoff takes provider answers from the desktop host only', async () => {
  const fixture = await createTempRepository()
  const { root } = fixture
  try {
    const { assignHandoffDestination, createHandoff } =
      await import('../src/modules/handoffs/core/handoffs/handoffs')
    const { createInitiative, requestInitiativeAuthorization } =
      await import('../src/modules/handoffs/core/initiatives/initiatives')
    const { authorizeInitiative } =
      await import('../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization')
    const { requestHandoffDispatch } =
      await import('../src/modules/handoffs/core/handoffDispatch/handoffDispatch')
    const { reserveHandoffRun } =
      await import('../src/modules/handoffs/core/handoffRuns/handoffRuns')
    const manager = await createAgentConversation({
      root,
      input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Plan' },
    })
    const implementation = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Implementation' },
    })
    const unrelated = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Unrelated' },
    })
    const { initiative } = await createInitiative({
      root,
      input: {
        managerConversationId: manager.id,
        title: 'Guard',
        objective: 'Keep provider answers with the person.',
        scope: { scope: 'Answers only.' },
      },
    })
    await requestInitiativeAuthorization({
      root,
      initiativeId: initiative.id,
      expectedScopeVersion: 1,
    })
    await authorizeInitiative({
      root,
      initiativeId: initiative.id,
      trustedHost: true,
      input: { confirmHuman: true, authorizedBy: 'Test Human', expectedScopeVersion: 1 },
    })
    const { handoff } = await createHandoff({
      root,
      input: {
        initiativeId: initiative.id,
        title: 'Run it',
        objective: 'Run it.',
        revision: { objective: 'Run it.', instructions: 'Run it.' },
      },
    })
    await assignHandoffDestination({
      root,
      handoffId: handoff.id,
      actor: { kind: 'system', reason: 'test' },
      input: { conversationId: implementation.id, expectedConversationId: null },
    })
    await requestHandoffDispatch({
      root,
      callerConversationId: manager.id,
      handoffId: handoff.id,
    })
    await reserveHandoffRun({ root, handoffId: handoff.id })
    await withServer({
      root,
      run: async (base) => {
        const conversation = (id: string) => `${base}/api/agent-conversations/${id}`
        // The Manager, or any agent that reaches the API, cannot allow a
        // permission or answer a native question for the person.
        const approval = await call({
          url: `${conversation(implementation.id)}/approvals/approval-1`,
          body: { decision: 'accept' },
        })
        assert.equal(approval.status, 403)
        assert.match(approval.body.error.message, /running a handoff/)
        const answer = await call({
          url: `${conversation(implementation.id)}/questions/question-1`,
          body: { cancelled: true },
        })
        assert.equal(answer.status, 403)
        const guessed = await call({
          url: `${conversation(implementation.id)}/approvals/approval-1`,
          body: { decision: 'accept' },
          headers: { 'x-agent-center-host': 'guess' },
        })
        assert.equal(guessed.status, 403)

        // A conversation without a handoff run answers over the API as before:
        // the request reaches the runtime, which has nothing pending.
        const ordinary = await call({
          url: `${conversation(unrelated.id)}/approvals/approval-1`,
          body: { decision: 'decline' },
        })
        assert.notEqual(ordinary.status, 403, JSON.stringify(ordinary.body))
        assert.doesNotMatch(JSON.stringify(ordinary.body), /running a handoff/)

        // The desktop host passes the guard; the runtime then answers.
        const fromHost = await host({
          url: `${conversation(implementation.id)}/approvals/approval-1`,
          body: { decision: 'decline' },
        })
        assert.notEqual(fromHost.status, 403, JSON.stringify(fromHost.body))
      },
    })
  } finally {
    await fixture.cleanup()
  }
})
