import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { connectClaudeProvider } from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  assignHandoffDestination,
  getHandoff,
} from '../src/modules/handoffs/core/handoffs/handoffs'
import { authorizeInitiative } from '../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import { getRunReport } from '../src/modules/handoffs/core/handoffReports/handoffReports'
import { createConversationRuntimeSupervisor } from '../src/server/agents/runtimeRecovery/supervisor'
import { MANAGER_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'
import { createTempRepository } from './helpers/fixtures'

/**
 * The whole loop through the real runtime: a Manager conversation calls its
 * handoff tools through the MCP server Agent Center gives it, the person
 * authorizes, the detached runtime supervisor delivers the instructions to an
 * implementation conversation, that agent reports through its own tools, and
 * the report comes back to the Manager as a new turn. Both agents are the
 * deterministic fake Claude Code CLI.
 */

const repository = resolve(import.meta.dirname, '..')

async function waitFor(props: { check: () => Promise<boolean>; label: string }) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((done) => setTimeout(done, 150))
  }
  throw new Error(`Timed out waiting for ${props.label}.`)
}

async function stopSupervisor(props: { root: string }): Promise<void> {
  const hash = createHash('sha256').update(props.root).digest('hex').slice(0, 24)
  const owner = await readFile(
    join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`, 'owner.json'),
    'utf8',
  )
    .then((data) => JSON.parse(data) as { root: string; pid: number })
    .catch(() => null)
  if (owner?.root === props.root && owner.pid > 1) {
    try {
      process.kill(owner.pid, 'SIGTERM')
    } catch {
      /* Already exited. */
    }
  }
}

const toolCalls = (calls: { tool: string; args?: unknown }[]) =>
  JSON.stringify({
    calls: calls.map((call) => ({ server: 'agent-center-handoffs', ...call })),
  })

/** The tool results the fake Manager put in its last reply. */
async function lastResults(props: { root: string; conversationId: string }) {
  const conversation = await getAgentConversation({
    root: props.root,
    id: props.conversationId,
  })
  // Coordinator notices are agent messages too and can land after the reply.
  const reply = conversation.messages
    .filter((message) => message.role === 'agent' && !message.handoff)
    .at(-1)
  const parsed = JSON.parse(reply?.text ?? '{}') as {
    results?: { tool: string; isError: boolean; text: string }[]
  }
  return (parsed.results ?? []).map((result) => ({
    ...result,
    value: result.isError ? null : JSON.parse(result.text),
  }))
}

test('a Manager hands work to an implementation agent and gets the report back as a turn', async () => {
  const fixture = await createTempRepository()
  const previous = { ...process.env }
  process.env.AC_CLAUDE_COMMAND = join(repository, 'tests', 'helpers', 'fakeClaude.mjs')
  process.env.FAKE_CLAUDE_SDK_DIR = join(
    repository,
    'node_modules',
    '@modelcontextprotocol',
    'sdk',
  )
  process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = join(
    fixture.root,
    '..',
    'claude-accounts-roundtrip',
  )
  const runtime = createConversationRuntimeSupervisor({ root: fixture.root })
  const { root } = fixture
  try {
    await connectClaudeProvider({ root, account: 'project' })
    const model = { modelId: 'claude-haiku-5-5', effort: 'medium' }
    const manager = await createAgentConversation({
      root,
      input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Coordinate', ...model },
    })
    const implementation = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Implement', ...model },
    })
    const turnSettles = async (conversationId: string, replies: number) =>
      waitFor({
        label: `reply ${replies} in ${conversationId}`,
        check: async () => {
          const state = await runtime.inspect({ conversationId })
          return (
            !state.busy &&
            state.conversation.messages.filter(
              (message) => message.role === 'agent' && !message.handoff,
            ).length >= replies
          )
        },
      })

    // 1. The Manager drafts an initiative and asks for authorization through its tools.
    await runtime.send({
      conversationId: manager.id,
      message: toolCalls([
        {
          tool: 'initiative_create',
          args: {
            title: 'Add a changelog',
            objective: 'Keep a changelog.',
            scope: {
              scope: 'Add CHANGELOG.md.',
              requirements: ['Create the file'],
            },
          },
        },
      ]),
    })
    await turnSettles(manager.id, 1)
    const [created] = await lastResults({ root, conversationId: manager.id })
    assert.equal(created.isError, false, created.text)
    const initiativeId = created.value.initiative.id as string
    await runtime.send({
      conversationId: manager.id,
      message: toolCalls([
        {
          tool: 'initiative_request_authorization',
          args: { id: initiativeId, expectedScopeVersion: 1 },
        },
      ]),
    })
    await turnSettles(manager.id, 2)

    // 2. The person authorizes through the trusted desktop host.
    await authorizeInitiative({
      root,
      initiativeId,
      input: {
        confirmHuman: true,
        authorizedBy: 'Jordan',
        expectedScopeVersion: 1,
      },
      trustedHost: true,
    })

    // 3. The Manager writes a handoff; it goes to the prepared conversation; the Manager dispatches.
    await runtime.send({
      conversationId: manager.id,
      message: toolCalls([
        {
          tool: 'handoff_create',
          args: {
            initiativeId,
            title: 'Write the changelog',
            revision: {
              objective: 'Add CHANGELOG.md.',
              instructions: 'Create CHANGELOG.md.',
            },
          },
        },
      ]),
    })
    await turnSettles(manager.id, 3)
    const [handoffCreated] = await lastResults({
      root,
      conversationId: manager.id,
    })
    assert.equal(handoffCreated.isError, false, handoffCreated.text)
    const handoffId = handoffCreated.value.handoff.id as string
    await assignHandoffDestination({
      root,
      handoffId,
      input: {
        conversationId: implementation.id,
        expectedConversationId: null,
      },
    })
    await runtime.send({
      conversationId: manager.id,
      message: toolCalls([{ tool: 'handoff_dispatch', args: { id: handoffId } }]),
    })
    await turnSettles(manager.id, 4)
    const [dispatched] = await lastResults({
      root,
      conversationId: manager.id,
    })
    assert.equal(dispatched.isError, false, dispatched.text)

    // 4. Agent Center runs it and routes the report back without anyone polling.
    await waitFor({
      label: 'the report to reach the Manager',
      check: async () =>
        (await getAgentConversation({ root, id: manager.id })).messages.some(
          (message) => message.handoff?.kind === 'report',
        ),
    })
    await turnSettles(manager.id, 5)

    const details = await getHandoff({ root, handoffId })
    assert.equal(details.runs.length, 1)
    assert.equal(details.runs[0].status, 'completed')
    assert.equal(details.runs[0].destinationConversationId, implementation.id)
    assert.equal(details.handoff.status, 'awaiting_review')
    const { report } = await getRunReport({ root, runId: details.runs[0].id })
    assert.equal(report?.summary, 'Fake Claude implemented the handoff.')

    const implementationThread = await getAgentConversation({
      root,
      id: implementation.id,
    })
    const instructions = implementationThread.messages.find(
      (message) => message.handoff?.kind === 'instructions',
    )
    assert.equal(instructions?.role, 'user')
    const managerThread = await getAgentConversation({ root, id: manager.id })
    const delivered = managerThread.messages.find(
      (message) => message.handoff?.kind === 'report',
    )
    assert.equal(delivered?.role, 'user')
    assert.match(delivered?.text ?? '', /Fake Claude implemented the handoff/)
    // The Manager ran a turn on it.
    assert.equal(managerThread.messages.at(-1)?.role, 'agent')
    // Credentials never reach a transcript.
    assert.equal(JSON.stringify(managerThread).includes('handoff-credentials'), false)
  } finally {
    runtime.close()
    await stopSupervisor({ root })
    process.env = previous
    await fixture.cleanup()
  }
})
