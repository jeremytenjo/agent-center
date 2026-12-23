/**
 * Regenerates `handoffs.json`, the API responses the Handoffs panel browser
 * tests serve. It builds a real project with the deterministic fake runtime
 * (one accepted handoff whose agent asked the Manager a question first, one
 * failed and one flagged handoff, plus an initiative awaiting authorization), then records what the real routes return, so the
 * fixtures always have the server's shapes.
 *
 *   node --import tsx --import ./tests/setupTestEnv.ts tests/browser/fixtures/generateHandoffFixtures.ts
 */
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

import { getAgentConversation } from '../../../src/core/agents/agentConversations/agentConversations'
import { flagHandoffAttention } from '../../../src/modules/handoffs/core/handoffDispatch/handoffDispatch'
import { requestInitiativeAuthorization } from '../../../src/modules/handoffs/core/initiatives/initiatives'
import { createHandoffCoordinator } from '../../../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import {
  acceptingManager,
  authorizedInitiativeViaTools,
  callTool,
  completedReport,
  configureTestCredentials,
  createAndDispatch,
  createFakeRuntime,
  revision,
  settle,
  setupManager,
  type ScriptedTurn,
} from '../../helpers/fakeHandoffRuntime'
import { createTempRepository } from '../../helpers/fixtures'

process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN = 'fixture-host-token'
const { agentCenterApiPlugin } = await import('../../../src/server/agentCenterApi')

await configureTestCredentials()
const fixture = await createTempRepository()
const { root } = fixture

const run = async (
  implementation: ScriptedTurn,
  manager: ScriptedTurn = acceptingManager,
) => {
  const runtime = createFakeRuntime({
    root,
    turns: { implementation, manager },
  })
  const coordinator = createHandoffCoordinator({
    root,
    runtime: runtime.port,
    intervalMs: 60_000,
  })
  try {
    await settle({ kick: coordinator.kick })
  } finally {
    coordinator.close()
  }
}

const { manager } = await setupManager({ root })
const { initiativeId } = await authorizedInitiativeViaTools({
  root,
  managerId: manager.id,
})
const { handoffId: accepted } = await createAndDispatch({
  root,
  managerId: manager.id,
  initiativeId,
  title: 'Index events',
})
// The agent asks which index name to use, the Manager answers from scope,
// the same run resumes and reports, and the Manager records a structured review.
const askingImplementation: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind === 'instructions') {
    await tool({
      role: 'implementation',
      tool: 'handoff_request_clarification',
      input: {
        question: 'Which index name should I use for the events table?',
        options: [{ label: 'idx_events_time' }, { label: 'events_project_time' }],
      },
    })
    return { reply: 'Asked the Manager; ending my turn.' }
  }
  if (handoff.kind === 'clarification_response') {
    await tool({
      role: 'implementation',
      tool: 'handoff_submit_report',
      input: { report: completedReport },
    })
    return { reply: 'Done with the Manager’s answer.' }
  }
  return { reply: 'Nothing to do.' }
}
const reviewingManager: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind === 'clarification_request') {
    await tool({
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: {
        clarificationId: handoff.clarificationId,
        answer: 'Use events_project_time; it matches the naming in db/indexes.sql.',
        choice: 'events_project_time',
      },
    })
    return { reply: 'Answered.' }
  }
  if (handoff.kind === 'report') {
    await tool({
      role: 'manager',
      tool: 'handoff_review',
      input: {
        id: handoff.handoffId,
        decision: 'accepted',
        criteria: [
          {
            criterion: 'Dashboard loads under one second',
            status: 'met',
            evidence: '0.4s measured locally by the agent',
            source: 'agent_reported',
          },
        ],
        verificationGaps: ['No runtime-recorded timing for the dashboard.'],
      },
    })
    return { reply: 'Accepted.' }
  }
  return { reply: 'Noted.' }
}
await run(askingImplementation, reviewingManager)
const { handoffId: failed } = await createAndDispatch({
  root,
  managerId: manager.id,
  initiativeId,
  title: 'Tune the cache',
})
await run(async () => ({ reply: 'Changed some settings.' }))
const flaggedCreated = await callTool({
  root,
  conversationId: manager.id,
  role: 'manager',
  tool: 'handoff_create',
  input: { initiativeId, title: 'Migrate the schema', revision },
})
const flagged = flaggedCreated.result.handoff.id as string
await flagHandoffAttention({
  root,
  handoffId: flagged,
  reason: 'Choose which conversation continues this work.',
})
const pending = await callTool({
  root,
  conversationId: manager.id,
  role: 'manager',
  tool: 'initiative_create',
  input: {
    title: 'Clean up logs',
    objective: 'Remove noisy logs.',
    scope: {
      scope: 'Logging only.',
      requirements: ['Quiet logs'],
      acceptanceCriteria: ['No noise'],
    },
  },
})
const pendingId = pending.result.initiative.id as string
await requestInitiativeAuthorization({
  root,
  initiativeId: pendingId,
  expectedScopeVersion: 1,
})

const server = await createServer({
  configFile: false,
  root,
  plugins: [agentCenterApiPlugin({ root })],
  server: { host: '127.0.0.1', port: 0 },
})
await server.listen()
const address = server.httpServer?.address()
if (!address || typeof address === 'string') throw new Error('No port.')
const base = `http://127.0.0.1:${address.port}`
const responses: Record<string, unknown> = {}
const record = async (path: string) => {
  const response = await fetch(`${base}${path}`)
  if (!response.ok)
    throw new Error(`${path}: ${response.status} ${await response.text()}`)
  responses[path] = await response.json()
}
try {
  const enc = encodeURIComponent
  for (const path of [
    '/api/handoffs/overview',
    '/api/handoffs/overview?filter=attention',
    '/api/handoffs/overview?filter=completed',
    `/api/handoffs/overview?conversationId=${enc(manager.id)}`,
    `/api/handoffs/overview?conversationId=${enc(manager.id)}&filter=attention`,
    `/api/initiatives/${enc(initiativeId)}`,
    `/api/initiatives/${enc(pendingId)}`,
    `/api/initiatives?managerConversationId=${enc(manager.id)}&limit=20`,
    `/api/agent-conversations/${enc(manager.id)}`,
    `/api/handoffs/decisions?managerConversationId=${enc(manager.id)}`,
  ])
    await record(path)
  for (const handoffId of [accepted, failed, flagged]) {
    await record(`/api/handoffs/${enc(handoffId)}`)
    await record(`/api/handoffs/${enc(handoffId)}?evidence=1`)
    await record(`/api/handoffs/${enc(handoffId)}/history?limit=200`)
    const detail = responses[`/api/handoffs/${enc(handoffId)}?evidence=1`] as
      | { runs?: { id: string }[] }
      | undefined
    for (const r of detail?.runs ?? []) {
      await record(`/api/handoffs/${enc(handoffId)}/runs/${enc(r.id)}/execution`)
      await record(`/api/handoffs/${enc(handoffId)}/runs/${enc(r.id)}/artifacts`)
    }
  }
} finally {
  await server.close()
}

const managerThread = await getAgentConversation({ root, id: manager.id })
await writeFile(
  fileURLToPath(new URL('./handoffs.json', import.meta.url)),
  `${JSON.stringify(
    {
      ids: { manager: manager.id, initiativeId, pendingId, accepted, failed, flagged },
      reportMessageId: managerThread.messages.find(
        (message) =>
          (message.handoff as { kind?: string } | undefined)?.kind === 'report',
      )?.id,
      responses,
    },
    null,
    2,
  )}\n`,
)
await fixture.cleanup()
process.exit(0)
