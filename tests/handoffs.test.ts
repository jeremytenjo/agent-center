import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createAgentConversation,
  deleteAgentConversation,
  updateAgentConversationInbox,
} from '../src/core/agents/agentConversations/agentConversations'
import { createAgentType } from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import {
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import {
  assignHandoffDestination,
  cancelHandoff,
  createHandoff,
  createHandoffRevision,
  getHandoff,
  listHandoffs,
} from '../src/modules/handoffs/core/handoffs/handoffs'
import {
  authorizeInitiative,
  cancelInitiative,
  closeInitiative,
  pauseInitiative,
  resumeInitiative,
  revokeInitiativeAuthorization,
} from '../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import {
  createInitiative,
  getInitiative,
  listInitiativeHistory,
  listInitiatives,
  requestInitiativeAuthorization,
  reviseInitiativeScope,
} from '../src/modules/handoffs/core/initiatives/initiatives'
import {
  finishHandoffRun,
  releaseHandoffRun,
  reserveHandoffRun,
  startHandoffRun,
} from '../src/modules/handoffs/core/handoffRuns/handoffRuns'
import {
  recordHandoffDelivery,
  recordHandoffDeliveryOutcome,
} from '../src/modules/handoffs/core/handoffDeliveries/handoffDeliveries'
import { reviewHandoff } from '../src/modules/handoffs/core/handoffReviews/handoffReviews'
import { MANAGER_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'
import type { ExecutionLimits } from '../src/schemas/handoff.schema'
import { createTempRepository } from './helpers/fixtures'

const human = { confirmHuman: true, actedBy: 'Jordan' } as const

async function setup() {
  const fixture = await createTempRepository()
  const manager = await createAgentConversation({
    root: fixture.root,
    input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Improve architecture' },
  })
  const task = await createAgentConversation({
    root: fixture.root,
    input: { typeId: 'task' },
  })
  const otherTask = await createAgentConversation({
    root: fixture.root,
    input: { typeId: 'task' },
  })
  return { fixture, root: fixture.root, manager, task, otherTask }
}

async function authorizedInitiative(props: {
  root: string
  managerId: string
  limits?: ExecutionLimits
}) {
  const { initiative } = await createInitiative({
    root: props.root,
    input: {
      managerConversationId: props.managerId,
      title: 'Speed up queries',
      objective: 'Make the dashboard load under one second.',
      scope: {
        scope: 'Optimize the dashboard queries.',
        requirements: ['Add indexes'],
        acceptanceCriteria: ['Dashboard loads under one second'],
        exclusions: ['No schema redesign'],
        ...(props.limits ? { limits: props.limits } : {}),
      },
    },
  })
  await requestInitiativeAuthorization({
    root: props.root,
    initiativeId: initiative.id,
    expectedScopeVersion: 1,
  })
  const authorized = await authorizeInitiative({
    root: props.root,
    initiativeId: initiative.id,
    input: { confirmHuman: true, authorizedBy: 'Jordan', expectedScopeVersion: 1 },
    trustedHost: true,
  })
  return { initiative: authorized.initiative, authorization: authorized.authorization }
}

const revision = {
  objective: 'Add the missing index.',
  instructions: 'Add an index on events(project_id, occurred_at) and measure.',
  verification: ['npm run test'],
}

async function readyHandoff(props: {
  root: string
  initiativeId: string
  destination: string
}) {
  const { handoff } = await createHandoff({
    root: props.root,
    input: {
      initiativeId: props.initiativeId,
      title: 'Index events',
      objective: 'Index the events table.',
      revision,
    },
  })
  await assignHandoffDestination({
    root: props.root,
    handoffId: handoff.id,
    input: { conversationId: props.destination, expectedConversationId: null },
  })
  return {
    handoff: (await getHandoff({ root: props.root, handoffId: handoff.id })).handoff,
  }
}

test('only a built-in Manager conversation can originate an initiative', async () => {
  const { fixture, root, task } = await setup()
  try {
    await assert.rejects(
      createInitiative({
        root,
        input: {
          managerConversationId: task.id,
          title: 'Sneaky',
          objective: 'Pretend to be a manager.',
          scope: { scope: 'Anything.' },
        },
      }),
      /built-in Manager type/,
    )
    const custom = await createAgentType({
      root,
      input: {
        name: 'Manager',
        systemPrompt: 'You are the Manager Agent for this project.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'low',
      },
    })
    const impostor = await createAgentConversation({
      root,
      input: { typeId: custom.type.id, title: 'Manager' },
    })
    await assert.rejects(
      createInitiative({
        root,
        input: {
          managerConversationId: impostor.id,
          title: 'Sneaky',
          objective: 'Pretend to be a manager.',
          scope: { scope: 'Anything.' },
        },
      }),
      /built-in Manager type/,
    )
    await assert.rejects(
      createInitiative({
        root,
        input: {
          managerConversationId: 'missing-conversation',
          title: 'Ghost',
          objective: 'No conversation.',
          scope: { scope: 'Anything.' },
        },
      }),
      /no longer exists/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('authorization is explicit, human-only, and tied to one immutable scope version', async () => {
  const { fixture, root, manager } = await setup()
  try {
    const { initiative } = await createInitiative({
      root,
      input: {
        managerConversationId: manager.id,
        title: 'Onboarding',
        objective: 'Redesign onboarding.',
        scope: { scope: 'Rework the first-run flow.' },
      },
    })
    assert.equal(initiative.status, 'draft')
    assert.equal(initiative.currentScopeVersion, 1)
    const authorize = (expectedScopeVersion: number, trustedHost = true) =>
      authorizeInitiative({
        root,
        initiativeId: initiative.id,
        input: { confirmHuman: true, authorizedBy: 'Jordan', expectedScopeVersion },
        trustedHost,
      })
    // Not requested yet, and never from an untrusted caller even with confirmHuman.
    await assert.rejects(authorize(1), /has not requested authorization/)
    await requestInitiativeAuthorization({
      root,
      initiativeId: initiative.id,
      expectedScopeVersion: 1,
    })
    await assert.rejects(authorize(1, false), /desktop host/)

    // A scope change before authorization makes the earlier view stale.
    await reviseInitiativeScope({
      root,
      initiativeId: initiative.id,
      input: {
        expectedScopeVersion: 1,
        reason: 'Add analytics.',
        scope: { scope: 'Rework the first-run flow and add analytics.' },
      },
    })
    await assert.rejects(authorize(1), /no longer current/)
    const { authorization } = await authorize(2)
    assert.equal(authorization.scopeVersion, 2)
    assert.equal(authorization.authorizedBy.kind, 'human')

    // Scope versions cannot be rewritten in storage.
    const { database } = getDatabase({})
    assert.throws(
      () =>
        database
          .prepare(
            "UPDATE initiative_scope_versions SET scope_json = '{}' WHERE initiative_id = ?",
          )
          .run(initiative.id),
      /immutable/,
    )

    // Expanding the scope ends executability until a new authorization.
    const revised = await reviseInitiativeScope({
      root,
      initiativeId: initiative.id,
      input: {
        expectedScopeVersion: 2,
        reason: 'Also redo pricing.',
        scope: {
          scope: 'Onboarding plus pricing.',
          limits: {
            maxConcurrentRuns: 5,
            maxAttemptsPerHandoff: 9,
            maxRevisionCycles: 9,
            maxTotalAttempts: 99,
          },
        },
      },
    })
    assert.equal(revised.initiative.status, 'awaiting_authorization')
    const details = await getInitiative({ root, initiativeId: initiative.id })
    // The old authorization still records version 2 and its original limits.
    const active = details.authorizations.find((item) => item.status === 'active')
    assert.equal(active?.scopeVersion, 2)
    assert.equal(active?.limits.maxConcurrentRuns, 1)
    const next = await authorize(3)
    assert.equal(next.authorization.limits.maxConcurrentRuns, 5)
    const history = await getInitiative({ root, initiativeId: initiative.id })
    assert.deepEqual(
      history.authorizations.map((item) => [item.scopeVersion, item.status]),
      [
        [2, 'superseded'],
        [3, 'active'],
      ],
    )
  } finally {
    await fixture.cleanup()
  }
})

test('pause, resume, revoke and cancel follow the lifecycle and block new work', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const { initiative } = await authorizedInitiative({ root, managerId: manager.id })
    const { handoff } = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    assert.equal(handoff.status, 'ready')

    await pauseInitiative({
      root,
      initiativeId: initiative.id,
      input: human,
      trustedHost: false,
    })
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: handoff.id }),
      /paused state/,
    )
    await assert.rejects(
      resumeInitiative({
        root,
        initiativeId: initiative.id,
        input: human,
        trustedHost: false,
      }),
      /desktop host/,
    )
    const resumed = await resumeInitiative({
      root,
      initiativeId: initiative.id,
      input: human,
      trustedHost: true,
    })
    assert.equal(resumed.initiative.status, 'authorized')

    // A reservation that has not started is released when authorization is revoked.
    const { run } = await reserveHandoffRun({ root, handoffId: handoff.id })
    await revokeInitiativeAuthorization({
      root,
      initiativeId: initiative.id,
      input: { ...human, reason: 'Changed my mind.' },
      trustedHost: false,
    })
    const after = await getHandoff({ root, handoffId: handoff.id })
    assert.equal(after.runs.find((item) => item.id === run.id)?.status, 'cancelled')
    assert.equal(after.handoff.status, 'ready')
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: handoff.id }),
      /cannot start new/,
    )
    await assert.rejects(
      resumeInitiative({
        root,
        initiativeId: initiative.id,
        input: human,
        trustedHost: true,
      }),
      /cannot be resumed/,
    )

    const cancelled = await cancelInitiative({
      root,
      initiativeId: initiative.id,
      input: human,
      trustedHost: false,
    })
    assert.equal(cancelled.initiative.status, 'cancelled')
    assert.ok(cancelled.initiative.closedAt)
    assert.equal(
      (await getHandoff({ root, handoffId: handoff.id })).handoff.status,
      'cancelled',
    )
    await assert.rejects(
      pauseInitiative({
        root,
        initiativeId: initiative.id,
        input: human,
        trustedHost: false,
      }),
      /cannot move from cancelled/,
    )
    // The conversations are untouched.
    const events = await listInitiativeHistory({ root, initiativeId: initiative.id })
    assert.ok(
      events.events.some((event) => event.type === 'initiative_authorization_revoked'),
    )
    assert.ok(events.events.some((event) => event.type === 'initiative_cancelled'))
  } finally {
    await fixture.cleanup()
  }
})

test('destinations must be eligible conversations of this project', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const { initiative } = await authorizedInitiative({ root, managerId: manager.id })
    const { handoff } = await createHandoff({
      root,
      input: { initiativeId: initiative.id, title: 'Draft', objective: 'Do a thing.' },
    })
    assert.equal(handoff.status, 'draft')
    assert.equal(handoff.destinationConversationId, null)
    const assign = (conversationId: string) =>
      assignHandoffDestination({
        root,
        handoffId: handoff.id,
        input: { conversationId, expectedConversationId: null },
      })
    await assert.rejects(assign(manager.id), /its own conversation/)
    const otherManager = await createAgentConversation({
      root,
      input: { typeId: MANAGER_AGENT_TYPE_ID },
    })
    await assert.rejects(assign(otherManager.id), /Manager conversation cannot be/)
    const setup2 = await createAgentConversation({
      root,
      input: { typeId: 'setup-assistant' },
    })
    await assert.rejects(assign(setup2.id), /not implementation destinations/)
    // Another project's conversation does not exist here.
    const elsewhere = await createTempRepository()
    try {
      const foreign = await createAgentConversation({
        root: elsewhere.root,
        input: { typeId: 'task' },
      })
      await assert.rejects(assign(foreign.id), /does not exist in this project/)
    } finally {
      await elsewhere.cleanup()
    }
    const archived = await createAgentConversation({ root, input: { typeId: 'task' } })
    await updateAgentConversationInbox({ root, id: archived.id, action: 'archive' })
    await assert.rejects(assign(archived.id), /archived conversation/)
    // A custom type is eligible.
    const custom = await createAgentType({
      root,
      input: {
        name: 'Builder',
        systemPrompt: 'Build.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'low',
      },
    })
    const builder = await createAgentConversation({
      root,
      input: { typeId: custom.type.id },
    })
    const assigned = await assign(builder.id)
    assert.equal(assigned.handoff.destinationConversationId, builder.id)
    // Still a draft until it has instructions.
    assert.equal(assigned.handoff.status, 'draft')

    // Replacing keeps the earlier assignment in history and rejects a stale view.
    await assert.rejects(assign(task.id), /destination changed/)
    await assignHandoffDestination({
      root,
      handoffId: handoff.id,
      input: {
        conversationId: task.id,
        expectedConversationId: builder.id,
        reason: 'Builder is busy.',
      },
    })
    const details = await getHandoff({ root, handoffId: handoff.id })
    assert.deepEqual(
      details.assignments.map((item) => [item.conversationId, item.endedAt === null]),
      [
        [builder.id, false],
        [task.id, true],
      ],
    )
    const byOld = await listHandoffs({
      root,
      query: { destinationConversationId: builder.id },
    })
    assert.deepEqual(
      byOld.handoffs.map((item) => item.id),
      [handoff.id],
    )
  } finally {
    await fixture.cleanup()
  }
})

test('revisions are immutable once dispatched and keep earlier instructions', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const { initiative } = await authorizedInitiative({ root, managerId: manager.id })
    const { handoff } = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    assert.equal(handoff.currentRevision, 1)
    const { run } = await reserveHandoffRun({ root, handoffId: handoff.id })
    assert.equal(run.revision, 1)
    await assert.rejects(
      createHandoffRevision({
        root,
        handoffId: handoff.id,
        input: { ...revision, expectedRevision: 1, instructions: 'Changed.' },
      }),
      /while it is dispatched/,
    )
    const { database } = getDatabase({})
    assert.throws(
      () =>
        database
          .prepare(
            "UPDATE handoff_revisions SET instructions = 'edited' WHERE handoff_id = ?",
          )
          .run(handoff.id),
      /immutable/,
    )
    await startHandoffRun({
      root,
      runId: run.id,
      references: { activitySessionId: 'session-1' },
    })
    await finishHandoffRun({
      root,
      runId: run.id,
      outcome: { status: 'completed', reportMessageId: 'message-9' },
    })
    await reviewHandoff({
      root,
      handoffId: handoff.id,
      actorConversationId: manager.id,
      decision: 'changes_requested',
      feedback: 'Measure before and after.',
    })
    await assert.rejects(
      createHandoffRevision({
        root,
        handoffId: handoff.id,
        input: { ...revision, expectedRevision: 0 },
      }),
      /at revision 1, not 0/,
    )
    const second = await createHandoffRevision({
      root,
      handoffId: handoff.id,
      input: {
        ...revision,
        expectedRevision: 1,
        instructions: 'Also measure.',
        reason: 'Review feedback.',
      },
    })
    assert.equal(second.revision.revision, 2)
    assert.equal(second.handoff.status, 'ready')
    const retry = await reserveHandoffRun({ root, handoffId: handoff.id })
    assert.equal(retry.run.revision, 2)
    const details = await getHandoff({ root, handoffId: handoff.id })
    assert.equal(details.revisions[0]?.instructions, revision.instructions)
    assert.ok(details.revisions[0]?.committedAt)
    assert.deepEqual(
      details.runs.map((item) => [item.revision, item.status]),
      [
        [1, 'completed'],
        [2, 'reserved'],
      ],
    )
    assert.equal(details.runs[0]?.activitySessionId, 'session-1')
    assert.equal(details.runs[0]?.reportMessageId, 'message-9')
  } finally {
    await fixture.cleanup()
  }
})

test('one active reservation per implementation conversation, reused across handoffs', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const { initiative } = await authorizedInitiative({
      root,
      managerId: manager.id,
      limits: {
        maxConcurrentRuns: 3,
        maxAttemptsPerHandoff: 3,
        maxRevisionCycles: 3,
        maxTotalAttempts: 20,
      },
    })
    const first = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    const second = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    const { run } = await reserveHandoffRun({ root, handoffId: first.handoff.id })
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: second.handoff.id }),
      /already reserved by another handoff run/,
    )
    // The storage constraint backs the domain check.
    const { database } = getDatabase({})
    const row = database
      .prepare('SELECT * FROM handoff_runs WHERE id = ?')
      .get(run.id) as Record<string, string>
    assert.throws(() =>
      database
        .prepare(
          `INSERT INTO handoff_runs (id, project_id, initiative_id, handoff_id, revision, authorization_id, scope_version, assignment_id, destination_conversation_id, status, created_at)
           SELECT 'duplicate', project_id, initiative_id, ?, 1, authorization_id, scope_version, (SELECT id FROM handoff_assignments WHERE handoff_id = ?), destination_conversation_id, 'reserved', created_at
           FROM handoff_runs WHERE id = ?`,
        )
        .run(second.handoff.id, second.handoff.id, row.id),
    )
    await startHandoffRun({ root, runId: run.id, references: {} })
    await finishHandoffRun({ root, runId: run.id, outcome: { status: 'completed' } })
    // The same conversation takes the next related handoff once it is free.
    const next = await reserveHandoffRun({ root, handoffId: second.handoff.id })
    assert.equal(next.run.destinationConversationId, task.id)
    const history = await listHandoffs({
      root,
      query: { destinationConversationId: task.id },
    })
    assert.equal(history.handoffs.length, 2)
  } finally {
    await fixture.cleanup()
  }
})

test('execution limits stop for a human decision and failed attempts keep history', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const { initiative } = await authorizedInitiative({
      root,
      managerId: manager.id,
      limits: {
        maxConcurrentRuns: 1,
        maxAttemptsPerHandoff: 2,
        maxRevisionCycles: 0,
        maxTotalAttempts: 5,
      },
    })
    const { handoff } = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    const attempt = async () => {
      const { run } = await reserveHandoffRun({ root, handoffId: handoff.id })
      await startHandoffRun({ root, runId: run.id, references: {} })
      await finishHandoffRun({
        root,
        runId: run.id,
        outcome: { status: 'failed', failure: 'Tests failed.' },
      })
      return run
    }
    await attempt()
    await attempt()
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: handoff.id }),
      /maxAttemptsPerHandoff/,
    )
    const details = await getInitiative({ root, initiativeId: initiative.id })
    assert.equal(details.initiative.status, 'awaiting_decision')
    const runs = (await getHandoff({ root, handoffId: handoff.id })).runs
    assert.deepEqual(
      runs.map((run) => run.status),
      ['failed', 'failed'],
    )
    // Revision cycles: zero allowed after the first dispatch.
    await assert.rejects(
      createHandoffRevision({
        root,
        handoffId: handoff.id,
        input: { ...revision, expectedRevision: 1 },
      }),
      /revision cycle limit/,
    )
    const events = await listInitiativeHistory({ root, initiativeId: initiative.id })
    assert.equal(
      events.events.filter((event) => event.type === 'execution_limit_reached').length,
      2,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('stale scope references, deleted Managers and unavailable destinations cannot run', async () => {
  const { fixture, root, manager, task, otherTask } = await setup()
  try {
    const { initiative } = await authorizedInitiative({ root, managerId: manager.id })
    const { handoff } = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    // Revision 1 was written under scope 1; scope 2 gets authorized.
    await reviseInitiativeScope({
      root,
      initiativeId: initiative.id,
      input: {
        expectedScopeVersion: 1,
        reason: 'Narrow it.',
        scope: { scope: 'Only one index.' },
      },
    })
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: handoff.id }),
      /awaiting_authorization state/,
    )
    await authorizeInitiative({
      root,
      initiativeId: initiative.id,
      input: { confirmHuman: true, authorizedBy: 'Jordan', expectedScopeVersion: 2 },
      trustedHost: true,
    })
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: handoff.id }),
      /written under scope version 1/,
    )
    await createHandoffRevision({
      root,
      handoffId: handoff.id,
      input: { ...revision, expectedRevision: 1 },
    })

    // A deleted destination is no longer eligible; a replacement can be assigned.
    await deleteAgentConversation({ root, id: task.id })
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: handoff.id }),
      /does not exist/,
    )
    await assignHandoffDestination({
      root,
      handoffId: handoff.id,
      input: {
        conversationId: otherTask.id,
        expectedConversationId: task.id,
        reason: 'Deleted.',
      },
    })
    const { run } = await reserveHandoffRun({ root, handoffId: handoff.id })
    await releaseHandoffRun({ root, runId: run.id, reason: 'Dispatch failed.' })

    // Deleting the Manager stops new work under its initiatives.
    await deleteAgentConversation({ root, id: manager.id })
    await assert.rejects(
      reserveHandoffRun({ root, handoffId: handoff.id }),
      /Manager conversation no longer exists/,
    )
    const details = await getHandoff({ root, handoffId: handoff.id })
    assert.equal(details.runs.length, 1)
    assert.equal(details.assignments.length, 2)
  } finally {
    await fixture.cleanup()
  }
})

test('handoffs stay with their initiative and accepted handoffs cannot reopen', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const one = await authorizedInitiative({ root, managerId: manager.id })
    const two = await authorizedInitiative({ root, managerId: manager.id })
    const otherManager = await createAgentConversation({
      root,
      input: { typeId: MANAGER_AGENT_TYPE_ID },
    })
    const three = await authorizedInitiative({ root, managerId: otherManager.id })
    const { handoff } = await readyHandoff({
      root,
      initiativeId: one.initiative.id,
      destination: task.id,
    })
    const { database } = getDatabase({})
    assert.throws(
      () =>
        database
          .prepare('UPDATE handoffs SET initiative_id = ? WHERE id = ?')
          .run(two.initiative.id, handoff.id),
      /cannot move between initiatives/,
    )
    // Handoffs from different initiatives can share the same conversations.
    await readyHandoff({ root, initiativeId: two.initiative.id, destination: task.id })
    await readyHandoff({ root, initiativeId: three.initiative.id, destination: task.id })
    const byManager = await listInitiatives({
      root,
      query: { managerConversationId: manager.id },
    })
    assert.equal(byManager.initiatives.length, 2)

    const { run } = await reserveHandoffRun({ root, handoffId: handoff.id })
    await startHandoffRun({ root, runId: run.id, references: {} })
    await finishHandoffRun({ root, runId: run.id, outcome: { status: 'completed' } })
    await assert.rejects(
      reviewHandoff({
        root,
        handoffId: handoff.id,
        actorConversationId: otherManager.id,
        decision: 'accepted',
      }),
      /own Manager/,
    )
    await reviewHandoff({
      root,
      handoffId: handoff.id,
      actorConversationId: manager.id,
      decision: 'accepted',
    })
    await assert.rejects(
      cancelHandoff({
        root,
        handoffId: handoff.id,
        actor: { kind: 'human', name: 'Jordan', trusted: false },
      }),
      /cannot move from accepted/,
    )
    assert.throws(
      () =>
        database
          .prepare("UPDATE handoffs SET status = 'ready', closed_at = NULL WHERE id = ?")
          .run(handoff.id),
      /reopen/,
    )
    const closed = await closeInitiative({
      root,
      initiativeId: one.initiative.id,
      actorConversationId: manager.id,
      outcome: 'completed',
      reason: 'All accepted.',
    })
    assert.equal(closed.initiative.status, 'completed')
    const details = await getInitiative({ root, initiativeId: one.initiative.id })
    assert.equal(details.authorizations[0]?.status, 'closed')
  } finally {
    await fixture.cleanup()
  }
})

test('deliveries are idempotent and keep failed attempts', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const { initiative } = await authorizedInitiative({ root, managerId: manager.id })
    const { handoff } = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    const input = {
      handoffId: handoff.id,
      purpose: 'implementation_instructions',
      revision: 1,
      idempotencyKey: `instructions:${handoff.id}:1`,
    }
    const first = await recordHandoffDelivery({ root, input })
    assert.equal(first.created, true)
    assert.equal(first.delivery.sourceConversationId, manager.id)
    assert.equal(first.delivery.destinationConversationId, task.id)
    const again = await recordHandoffDelivery({ root, input })
    assert.equal(again.created, false)
    assert.equal(again.delivery.id, first.delivery.id)
    await assert.rejects(
      recordHandoffDelivery({ root, input: { ...input, purpose: 'review_feedback' } }),
      /different delivery/,
    )
    await assert.rejects(
      recordHandoffDelivery({
        root,
        input: {
          ...input,
          revision: undefined,
          idempotencyKey: 'instructions-without-revision',
        },
      }),
      /specific revision/,
    )
    const failed = await recordHandoffDeliveryOutcome({
      root,
      deliveryId: first.delivery.id,
      outcome: { status: 'failed', failure: 'Destination busy.' },
    })
    assert.equal(failed.delivery.attemptCount, 1)
    const delivered = await recordHandoffDeliveryOutcome({
      root,
      deliveryId: first.delivery.id,
      outcome: { status: 'delivered', messageId: 'message-1' },
    })
    assert.equal(delivered.delivery.attemptCount, 2)
    await assert.rejects(
      recordHandoffDeliveryOutcome({
        root,
        deliveryId: first.delivery.id,
        outcome: { status: 'failed', failure: 'x' },
      }),
      /delivered state cannot change/,
    )
    const report = await recordHandoffDelivery({
      root,
      input: {
        handoffId: handoff.id,
        purpose: 'implementation_report',
        idempotencyKey: `report:${handoff.id}`,
      },
    })
    assert.equal(report.delivery.sourceConversationId, task.id)
    assert.equal(report.delivery.destinationConversationId, manager.id)
    const types = (
      await listInitiativeHistory({ root, initiativeId: initiative.id })
    ).events.map((event) => event.type)
    assert.ok(types.includes('delivery_failed'))
    assert.ok(types.includes('delivery_succeeded'))
  } finally {
    await fixture.cleanup()
  }
})

test('records persist across connections and state commits atomically with events', async () => {
  const { fixture, root, manager, task } = await setup()
  try {
    const { initiative } = await authorizedInitiative({ root, managerId: manager.id })
    const { handoff } = await readyHandoff({
      root,
      initiativeId: initiative.id,
      destination: task.id,
    })
    const before = (await listInitiativeHistory({ root, initiativeId: initiative.id }))
      .events.length
    // A failed transition rolls back its events too.
    await assert.rejects(
      reviewHandoff({
        root,
        handoffId: handoff.id,
        actorConversationId: manager.id,
        decision: 'accepted',
      }),
      /cannot move from ready/,
    )
    assert.equal(
      (await listInitiativeHistory({ root, initiativeId: initiative.id })).events.length,
      before,
    )
    closeDatabase({})
    const reopened = await getInitiative({ root, initiativeId: initiative.id })
    assert.equal(reopened.initiative.status, 'authorized')
    assert.equal(reopened.handoffs[0]?.id, handoff.id)
    assert.equal(reopened.handoffs[0]?.destinationConversationId, task.id)
    const page = await listInitiativeHistory({
      root,
      initiativeId: initiative.id,
      limit: 2,
    })
    assert.equal(page.events.length, 2)
    assert.ok(page.nextSequence)
    const rest = await listInitiativeHistory({
      root,
      initiativeId: initiative.id,
      afterSequence: page.nextSequence ?? 0,
    })
    assert.equal(page.events.length + rest.events.length, before)
    const { database } = getDatabase({})
    assert.throws(
      () => database.prepare('DELETE FROM handoff_events').run(),
      /append-only/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('project isolation and pagination of initiatives', async () => {
  const { fixture, root, manager } = await setup()
  const other = await createTempRepository()
  try {
    const created = await Promise.all(
      [1, 2, 3].map(async (index) => {
        const { initiative } = await createInitiative({
          root,
          input: {
            managerConversationId: manager.id,
            title: `Initiative ${index}`,
            objective: 'Objective.',
            scope: { scope: 'Scope.' },
          },
        })
        return initiative
      }),
    )
    const first = await listInitiatives({ root, query: { limit: '2' } })
    assert.equal(first.initiatives.length, 2)
    assert.ok(first.nextCursor)
    const second = await listInitiatives({
      root,
      query: { limit: '2', cursor: first.nextCursor },
    })
    assert.equal(second.initiatives.length, 1)
    assert.equal(second.nextCursor, null)
    assert.deepEqual(
      [...first.initiatives, ...second.initiatives].map((item) => item.id).sort(),
      created.map((item) => item.id).sort(),
    )
    assert.equal((await listInitiatives({ root: other.root })).initiatives.length, 0)
    await assert.rejects(
      getInitiative({ root: other.root, initiativeId: created[0]!.id }),
      /does not exist in this project/,
    )
  } finally {
    await other.cleanup()
    await fixture.cleanup()
  }
})
