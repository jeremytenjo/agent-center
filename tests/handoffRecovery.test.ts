import assert from 'node:assert/strict'
import test, { before } from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { finishHandoffRun } from '../src/modules/handoffs/core/handoffRuns/handoffRuns'
import { getHandoff } from '../src/modules/handoffs/core/handoffs/handoffs'
import { plannedConversationId } from '../src/modules/handoffs/core/handoffAssignment/handoffAssignment'
import { createHandoffCoordinator } from '../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import type { HandoffRuntimePort } from '../src/modules/handoffs/server/handoffCoordinator/utils/handoffRuntimePort'
import type { ConversationHandoffMarker } from '../src/schemas/handoff.schema'
import {
  acceptingManager,
  authorizedInitiativeViaTools,
  configureTestCredentials,
  createAndDispatch,
  createFakeRuntime,
  reportingImplementation,
  settle,
  setupManager,
  type ScriptedTurn,
} from './helpers/fakeHandoffRuntime'
import { createTempRepository } from './helpers/fixtures'

/**
 * Each test stops the coordinator at one point between two durable steps, the
 * way a crash of the runtime supervisor would, then starts a fresh coordinator
 * and runtime against the same records. A crash is a step that never returns:
 * the first coordinator's cycle hangs there and is abandoned, its locks with
 * it, as they would be with the process.
 */

before(async () => {
  await configureTestCredentials()
})

const never = () => new Promise<never>(() => undefined)

async function until(props: { check: () => Promise<boolean>; label: string }) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`Timed out waiting for ${props.label}.`)
}

async function prepare() {
  const fixture = await createTempRepository()
  const { root } = fixture
  const { manager } = await setupManager({ root })
  const { initiativeId } = await authorizedInitiativeViaTools({
    root,
    managerId: manager.id,
  })
  const { handoffId } = await createAndDispatch({
    root,
    managerId: manager.id,
    initiativeId,
  })
  return { fixture, root, manager, handoffId }
}

/** Starts a coordinator whose cycle may hang at the crash point; returns once the point is reached. */
async function crashAt(props: {
  root: string
  port: HandoffRuntimePort
  reached: () => Promise<boolean>
  label: string
}) {
  const coordinator = createHandoffCoordinator({
    root: props.root,
    runtime: props.port,
    intervalMs: 60_000,
  })
  let stopped = false
  void (async () => {
    // Cycles continue until one hangs at the crash point.
    while (!stopped) await coordinator.kick()
  })()
  try {
    await until({ check: props.reached, label: props.label })
  } finally {
    stopped = true
    coordinator.close()
  }
}

/** A fresh supervisor: new runtime, new locks, the same records. */
async function recover(props: {
  root: string
  turns?: { implementation: ScriptedTurn; manager: ScriptedTurn }
  cycles?: number
}) {
  const runtime = createFakeRuntime({
    root: props.root,
    turns: props.turns ?? {
      implementation: reportingImplementation,
      manager: acceptingManager,
    },
  })
  const errors: string[] = []
  const coordinator = createHandoffCoordinator({
    root: props.root,
    runtime: runtime.port,
    intervalMs: 60_000,
    onError: (error) => errors.push(String(error)),
  })
  try {
    await settle({ kick: coordinator.kick, cycles: props.cycles })
  } finally {
    coordinator.close()
  }
  return { runtime, errors }
}

async function markers(props: { root: string; conversationId: string; kind: string }) {
  const conversation = await getAgentConversation({
    root: props.root,
    id: props.conversationId,
  })
  return conversation.messages.filter(
    (message) => (message.handoff as { kind?: string } | undefined)?.kind === props.kind,
  )
}

async function assertAcceptedOnce(props: {
  root: string
  handoffId: string
  managerId: string
}) {
  const details = await getHandoff({ root: props.root, handoffId: props.handoffId })
  assert.equal(details.handoff.status, 'accepted')
  assert.equal(details.runs.length, 1, 'recovery never starts a second attempt')
  const implementationId = details.runs[0].destinationConversationId
  assert.equal(
    (
      await markers({
        root: props.root,
        conversationId: implementationId,
        kind: 'instructions',
      })
    ).length,
    1,
    'the instructions are in the implementation thread exactly once',
  )
  assert.equal(
    (await markers({ root: props.root, conversationId: props.managerId, kind: 'report' }))
      .length,
    1,
    'the report reaches the Manager exactly once',
  )
  return { details }
}

test('crash window (a): a conversation created before its assignment is reused, not duplicated', async () => {
  const { fixture, root, manager, handoffId } = await prepare()
  try {
    // The supervisor created the planned conversation and died before recording the assignment.
    const { conversationId } = plannedConversationId({ handoffId, assignmentCount: 0 })
    await createAgentConversation({
      root,
      id: conversationId,
      input: { typeId: 'task', title: 'Index events' },
    })
    const before = await getHandoff({ root, handoffId })
    assert.equal(before.assignments.length, 0)

    const { errors } = await recover({ root })
    assert.deepEqual(errors, [])
    const { details } = await assertAcceptedOnce({
      root,
      handoffId,
      managerId: manager.id,
    })
    assert.equal(details.runs[0].destinationConversationId, conversationId)
    assert.equal(details.assignments.length, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('crash window (b): a reservation made before the instructions were submitted is delivered once', async () => {
  const { fixture, root, manager, handoffId } = await prepare()
  try {
    const crashed = createFakeRuntime({
      root,
      turns: { implementation: reportingImplementation, manager: acceptingManager },
    })
    const reserved = async () =>
      (await getHandoff({ root, handoffId })).runs.some(
        (run) => run.status === 'reserved',
      )
    // The delivery step inspects the conversation after the reservation; the
    // crash is there. The crash point is reached only once the cycle actually
    // hangs in it: a reserved run alone appears before the delivery is
    // recorded, and treating it as the crash let the abandoned cycle keep
    // writing while the test read the records (the Phase 5 flake).
    let reached = false
    const port: HandoffRuntimePort = {
      ...crashed.port,
      inspect: async (conversationId) => {
        if (conversationId !== manager.id && (await reserved())) {
          reached = true
          return never()
        }
        return crashed.port.inspect(conversationId)
      },
    }
    await crashAt({ root, port, reached: async () => reached, label: 'the reservation' })
    const left = await getHandoff({ root, handoffId })
    assert.equal(left.runs[0].status, 'reserved')
    assert.equal(left.deliveries.length, 1, 'the delivery is recorded before its send')
    assert.equal(left.deliveries[0].submittedAt, null)
    assert.equal(crashed.sent.length, 0)

    const { errors } = await recover({ root })
    assert.deepEqual(errors, [])
    await assertAcceptedOnce({ root, handoffId, managerId: manager.id })
  } finally {
    await fixture.cleanup()
  }
})

test('crash window (c): a delivery marked submitted before the provider was invoked is sent once', async () => {
  const { fixture, root, manager, handoffId } = await prepare()
  try {
    const crashed = createFakeRuntime({
      root,
      turns: { implementation: reportingImplementation, manager: acceptingManager },
    })
    let reached = false
    const port: HandoffRuntimePort = {
      ...crashed.port,
      send: async () => {
        reached = true
        return never()
      },
    }
    await crashAt({ root, port, reached: async () => reached, label: 'the send' })
    const left = await getHandoff({ root, handoffId })
    const instructions = left.deliveries.find(
      (delivery) => delivery.purpose === 'implementation_instructions',
    )
    assert.ok(instructions?.submittedAt, 'the submission was marked before the send')
    assert.equal(instructions.status, 'pending')
    const implementationId = left.runs[0].destinationConversationId
    assert.equal(
      (await markers({ root, conversationId: implementationId, kind: 'instructions' }))
        .length,
      0,
    )

    const { errors } = await recover({ root })
    assert.deepEqual(errors, [])
    await assertAcceptedOnce({ root, handoffId, managerId: manager.id })
  } finally {
    await fixture.cleanup()
  }
})

test('crash window (d): instructions that reached the thread before the runtime acknowledged are not resent', async () => {
  const { fixture, root, handoffId } = await prepare()
  try {
    let reached = false
    const crashed = createFakeRuntime({
      root,
      turns: { implementation: reportingImplementation, manager: acceptingManager },
    })
    const port: HandoffRuntimePort = {
      ...crashed.port,
      send: async ({ conversationId, message, handoff }) => {
        // The provider has the turn: the message is in the thread, the acknowledgment never returns.
        await appendAgentConversationMessages({
          root,
          id: conversationId,
          messages: [{ role: 'user', text: message, handoff }],
        })
        reached = true
        return never()
      },
    }
    await crashAt({
      root,
      port,
      reached: async () => reached,
      label: 'the provider turn',
    })
    const left = await getHandoff({ root, handoffId })
    assert.equal(left.runs[0].status, 'reserved')
    const implementationId = left.runs[0].destinationConversationId
    const [delivered] = await markers({
      root,
      conversationId: implementationId,
      kind: 'instructions',
    })
    assert.ok(delivered)

    // The turn itself ran in the provider; the recovered runtime only reports what it did.
    const runtime = createFakeRuntime({
      root,
      turns: { implementation: reportingImplementation, manager: acceptingManager },
    })
    const coordinator = createHandoffCoordinator({
      root,
      runtime: runtime.port,
      intervalMs: 60_000,
    })
    try {
      await coordinator.kick()
    } finally {
      coordinator.close()
    }
    const recovered = await getHandoff({ root, handoffId })
    assert.equal(
      recovered.runs[0].status,
      'running',
      'the run starts from the delivered message',
    )
    const instructions = recovered.deliveries.find(
      (delivery) => delivery.purpose === 'implementation_instructions',
    )
    assert.equal(instructions?.status, 'delivered')
    assert.equal(instructions?.messageId, delivered.id)
    assert.equal(
      runtime.sent.filter((item) => item.handoff.kind === 'instructions').length,
      0,
      'the instructions are not sent again',
    )
    assert.equal(
      (await markers({ root, conversationId: implementationId, kind: 'instructions' }))
        .length,
      1,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('crash window (e): a report persisted before routing reaches the Manager once', async () => {
  const { fixture, root, manager, handoffId } = await prepare()
  try {
    // One cycle delivers the instructions; the scripted turn submits its report.
    const first = createFakeRuntime({
      root,
      turns: { implementation: reportingImplementation, manager: acceptingManager },
    })
    const coordinator = createHandoffCoordinator({
      root,
      runtime: first.port,
      intervalMs: 60_000,
    })
    try {
      await coordinator.kick()
    } finally {
      coordinator.close()
    }
    // The settle step recorded the completed run; the crash came before its outcome was routed.
    const running = (await getHandoff({ root, handoffId })).runs[0]
    await finishHandoffRun({ root, runId: running.id, outcome: { status: 'completed' } })
    const left = await getHandoff({ root, handoffId })
    assert.equal(left.runs[0].status, 'completed')
    assert.equal(
      left.deliveries.filter((delivery) => delivery.purpose === 'implementation_report')
        .length,
      0,
    )

    const { errors } = await recover({ root })
    assert.deepEqual(errors, [])
    const { details } = await assertAcceptedOnce({
      root,
      handoffId,
      managerId: manager.id,
    })
    assert.equal(
      details.deliveries.filter(
        (delivery) => delivery.purpose === 'implementation_report',
      ).length,
      1,
    )
  } finally {
    await fixture.cleanup()
  }
})

for (const variant of ['before', 'after'] as const)
  test(`crash window (f): a report submitted to the Manager ${variant === 'before' ? 'before it reached the thread is sent once' : 'that reached the thread is not sent again'}`, async () => {
    const { fixture, root, manager, handoffId } = await prepare()
    try {
      let reached = false
      const crashed = createFakeRuntime({
        root,
        turns: { implementation: reportingImplementation, manager: acceptingManager },
      })
      const port: HandoffRuntimePort = {
        ...crashed.port,
        send: async (input) => {
          const marker = input.handoff as ConversationHandoffMarker
          if (marker.kind !== 'report') return crashed.port.send(input)
          if (variant === 'after')
            await appendAgentConversationMessages({
              root,
              id: input.conversationId,
              messages: [{ role: 'user', text: input.message, handoff: marker }],
            })
          reached = true
          return never()
        },
      }
      await crashAt({
        root,
        port,
        reached: async () => reached,
        label: 'the Manager send',
      })
      const left = await getHandoff({ root, handoffId })
      const report = left.deliveries.find(
        (delivery) => delivery.purpose === 'implementation_report',
      )
      assert.ok(report?.submittedAt)
      assert.equal(report.status, 'pending')

      const { runtime, errors } = await recover({ root })
      assert.deepEqual(errors, [])
      const managerSends = runtime.sent.filter((item) => item.handoff.kind === 'report')
      assert.equal(managerSends.length, variant === 'before' ? 1 : 0)
      const recovered = await getHandoff({ root, handoffId })
      assert.equal(
        recovered.deliveries.find((delivery) => delivery.id === report.id)?.status,
        'delivered',
      )
      assert.equal(
        (await markers({ root, conversationId: manager.id, kind: 'report' })).length,
        1,
        'the Manager thread has the report exactly once',
      )
      if (variant === 'before') assert.equal(recovered.handoff.status, 'accepted')
    } finally {
      await fixture.cleanup()
    }
  })
