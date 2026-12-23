import assert from 'node:assert/strict'
import test, { before } from 'node:test'

import { getAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { getHandoff } from '../src/modules/handoffs/core/handoffs/handoffs'
import { getHandoffOverview } from '../src/modules/handoffs/core/handoffOverview/handoffOverview'
import { createHandoffCoordinator } from '../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import {
  acceptingManager,
  authorizedInitiativeViaTools,
  callTool,
  completedReport,
  configureTestCredentials,
  createAndDispatch,
  createFakeRuntime,
  reportingImplementation,
  settle,
  setupManager,
  type ScriptedTurn,
} from './helpers/fakeHandoffRuntime'
import { createTempRepository, writeProjectConfig } from './helpers/fixtures'

before(async () => {
  await configureTestCredentials()
})

/**
 * Two Managers coordinate in one project. Implementation turns stay "running"
 * (the runtime reports the conversation busy) until the test finishes them,
 * so the coordinator's concurrency decisions can be observed between cycles.
 */
async function twoManagers(props: { agentWorktrees: boolean }) {
  const fixture = await createTempRepository()
  const { root } = fixture
  await writeProjectConfig({
    root,
    source: `export default { workspaces: { agentWorktrees: ${props.agentWorktrees} } }\n`,
  })
  const { manager: first } = await setupManager({ root })
  const { manager: second } = await setupManager({ root })
  const { initiativeId: firstInitiative } = await authorizedInitiativeViaTools({
    root,
    managerId: first.id,
  })
  const { initiativeId: secondInitiative } = await authorizedInitiativeViaTools({
    root,
    managerId: second.id,
  })
  const { handoffId: firstA } = await createAndDispatch({
    root,
    managerId: first.id,
    initiativeId: firstInitiative,
    title: 'First A',
  })
  const { handoffId: firstB } = await createAndDispatch({
    root,
    managerId: first.id,
    initiativeId: firstInitiative,
    title: 'First B',
  })
  const { handoffId: secondA } = await createAndDispatch({
    root,
    managerId: second.id,
    initiativeId: secondInitiative,
    title: 'Second A',
  })

  let holdTurns = true
  let implementation: ScriptedTurn = async () => ({ reply: null })
  const runtime = createFakeRuntime({
    root,
    turns: {
      implementation: (turn) => implementation(turn),
      manager: acceptingManager,
    },
  })
  // A delivered implementation turn keeps its conversation busy until finished.
  const send = runtime.port.send
  runtime.port.send = async (input) => {
    const result = await send(input)
    if (holdTurns && input.handoff.kind === 'instructions')
      runtime.busy.add(input.conversationId)
    return result
  }
  const errors: string[] = []
  const coordinator = createHandoffCoordinator({
    root,
    runtime: runtime.port,
    intervalMs: 60_000,
    onError: (error) => errors.push(String(error)),
  })
  /** Finishes every running implementation turn with a report. */
  const finishRunning = async () => {
    for (const conversationId of runtime.busy) {
      const submitted = await callTool({
        root,
        conversationId,
        role: 'implementation',
        tool: 'handoff_submit_report',
        input: { report: completedReport },
      })
      assert.ok(submitted.ok, submitted.error?.message ?? '')
      await appendAgentConversationMessages({
        root,
        id: conversationId,
        messages: [{ role: 'agent', text: 'Done.' }],
      })
      runtime.busy.delete(conversationId)
    }
  }
  const statuses = async () =>
    Object.fromEntries(
      await Promise.all(
        Object.entries({ firstA, firstB, secondA }).map(async ([name, handoffId]) => [
          name,
          (await getHandoff({ root, handoffId })).handoff.status,
        ]),
      ),
    )
  return {
    fixture,
    root,
    first,
    second,
    firstInitiative,
    secondInitiative,
    ids: { firstA, firstB, secondA },
    runtime,
    coordinator,
    errors,
    finishRunning,
    statuses,
    useReportingTurns: () => {
      holdTurns = false
      implementation = reportingImplementation
    },
  }
}

async function reportsIn(props: { root: string; managerId: string }) {
  const conversation = await getAgentConversation({
    root: props.root,
    id: props.managerId,
  })
  return conversation.messages
    .map(
      (message) => message.handoff as { kind?: string; handoffId?: string } | undefined,
    )
    .filter((marker) => marker?.kind === 'report')
    .map((marker) => marker!.handoffId)
}

test('two Managers run independently with isolated worktrees and cannot touch each other', async () => {
  const setup = await twoManagers({ agentWorktrees: true })
  const { root, first, second, ids, coordinator } = setup
  try {
    // A Manager cannot dispatch, review or cancel another Manager's handoff.
    for (const [tool, input] of [
      ['handoff_dispatch', { id: ids.firstA }],
      ['handoff_review', { id: ids.firstA, decision: 'accepted' }],
      ['handoff_cancel', { id: ids.firstA, reason: 'not mine' }],
      ['initiative_get', { id: setup.firstInitiative }],
    ] as const) {
      const attempt = await callTool({
        root,
        conversationId: second.id,
        role: 'manager',
        tool,
        input,
      })
      assert.equal(attempt.ok, false, `${tool} on another Manager's record is rejected`)
    }

    await coordinator.kick()
    // Each initiative runs up to its own limit; the two Managers do not share one.
    assert.deepEqual(await setup.statuses(), {
      firstA: 'implementing',
      firstB: 'queued',
      secondA: 'implementing',
    })
    const firstRun = (await getHandoff({ root, handoffId: ids.firstA })).runs[0]
    const secondRun = (await getHandoff({ root, handoffId: ids.secondA })).runs[0]
    assert.notEqual(
      firstRun.destinationConversationId,
      secondRun.destinationConversationId,
    )
    for (const run of [firstRun, secondRun]) {
      const conversation = await getAgentConversation({
        root,
        id: run.destinationConversationId,
      })
      assert.notEqual(
        conversation.agentWorktree,
        false,
        'each implementation is isolated',
      )
    }

    // The queued handoff says why it waits, in its own Manager's scope only.
    const firstScope = await getHandoffOverview({
      root,
      query: { conversationId: first.id },
    })
    const waitingB = firstScope.initiatives
      .flatMap((item) => item.handoffs)
      .find((item) => item.handoff.id === ids.firstB)
    assert.match(waitingB?.waiting?.reason ?? '', /as many implementations as it allows/)
    const secondScope = await getHandoffOverview({
      root,
      query: { conversationId: second.id },
    })
    assert.deepEqual(
      secondScope.initiatives.map((item) => item.initiative.id),
      [setup.secondInitiative],
    )
    assert.deepEqual(secondScope.summary, {
      active: 1,
      queued: 0,
      attention: 0,
      completed: 0,
    })
    assert.deepEqual(firstScope.summary, {
      active: 1,
      queued: 1,
      attention: 0,
      completed: 0,
    })

    await setup.finishRunning()
    setup.useReportingTurns()
    await settle({ kick: coordinator.kick, cycles: 8 })
    assert.deepEqual(await setup.statuses(), {
      firstA: 'accepted',
      firstB: 'accepted',
      secondA: 'accepted',
    })
    // Every report returned to the Manager that originated it, and only there.
    assert.deepEqual(
      (await reportsIn({ root, managerId: first.id })).sort(),
      [ids.firstA, ids.firstB].sort(),
    )
    assert.deepEqual(await reportsIn({ root, managerId: second.id }), [ids.secondA])
    assert.deepEqual(setup.errors, [])
  } finally {
    coordinator.close()
    await setup.fixture.cleanup()
  }
})

test('without worktrees, handoffs of different Managers take turns in the shared checkout', async () => {
  const setup = await twoManagers({ agentWorktrees: false })
  const { root, ids, coordinator, runtime } = setup
  try {
    let maxConcurrent = 0
    const observe = async () => {
      const running = (
        await Promise.all(
          Object.values(ids).map(async (handoffId) =>
            (await getHandoff({ root, handoffId })).runs.filter((run) =>
              ['reserved', 'running'].includes(run.status),
            ),
          ),
        )
      ).flat()
      maxConcurrent = Math.max(maxConcurrent, running.length)
      return running
    }

    await coordinator.kick()
    const running = await observe()
    assert.equal(running.length, 1, 'one handoff at a time in the shared checkout')
    const conversation = await getAgentConversation({
      root,
      id: running[0].destinationConversationId,
    })
    assert.equal(conversation.agentWorktree, false)
    const overview = await getHandoffOverview({ root })
    const waiting = overview.initiatives
      .flatMap((item) => item.handoffs)
      .filter((item) => item.handoff.status === 'queued')
    assert.ok(waiting.length >= 1)
    assert.ok(
      waiting.some((item) => /shared project checkout/.test(item.waiting?.reason ?? '')),
      'a queued handoff of the other Manager waits for the shared checkout',
    )

    // Finish one turn at a time and check that no two runs ever overlap.
    for (let round = 0; round < 6; round += 1) {
      await setup.finishRunning()
      await coordinator.kick()
      await coordinator.kick()
      await observe()
      if (Object.values(await setup.statuses()).every((status) => status === 'accepted'))
        break
    }
    assert.equal(maxConcurrent, 1)
    assert.deepEqual(await setup.statuses(), {
      firstA: 'accepted',
      firstB: 'accepted',
      secondA: 'accepted',
    })
    assert.equal(runtime.busy.size, 0)
    assert.deepEqual(setup.errors, [])
  } finally {
    coordinator.close()
    await setup.fixture.cleanup()
  }
})
