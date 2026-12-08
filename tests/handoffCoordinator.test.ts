import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { before } from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
  updateAgentConversationInbox,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  getHandoff,
  getRunReport,
  plannedConversationId,
  revokeInitiativeAuthorization,
} from '../src/modules/handoffs/core'
import {
  createHandoffCoordinator,
  executeHandoffTool,
  issueHandoffCredential,
  revokeHandoffCredentials,
  verifyHandoffCredential,
} from '../src/modules/handoffs/server'
import {
  authorizedInitiativeViaTools,
  callTool,
  completedReport,
  configureTestCredentials,
  createFakeRuntime,
  setupManager,
  type ScriptedTurn,
} from './helpers/fakeHandoffRuntime'
import { createTempRepository } from './helpers/fixtures'

before(async () => {
  await configureTestCredentials()
})

const revision = {
  objective: 'Index the events table.',
  instructions: 'Add an index on events(project_id, occurred_at) and measure.',
  acceptanceCriteria: ['Dashboard loads under one second'],
}

async function createAndDispatch(props: {
  root: string
  managerId: string
  initiativeId: string
}) {
  const created = await callTool({
    root: props.root,
    conversationId: props.managerId,
    role: 'manager',
    tool: 'handoff_create',
    input: { initiativeId: props.initiativeId, title: 'Index events', revision },
  })
  assert.ok(created.ok, created.error?.message ?? '')
  const handoffId = created.result.handoff.id as string
  const dispatched = await callTool({
    root: props.root,
    conversationId: props.managerId,
    role: 'manager',
    tool: 'handoff_dispatch',
    input: { id: handoffId },
  })
  assert.ok(dispatched.ok, dispatched.error?.message ?? '')
  return { handoffId }
}

/** Runs coordinator cycles until nothing changes or the limit is reached. */
async function settle(props: { kick: () => Promise<void>; cycles?: number }) {
  for (let index = 0; index < (props.cycles ?? 6); index += 1) await props.kick()
}

const reportingImplementation: ScriptedTurn = async ({ tool }) => {
  const assignment = await tool({
    role: 'implementation',
    tool: 'handoff_get_assignment',
    input: {},
  })
  assert.ok(assignment.ok)
  assert.ok(assignment.result.assignment, 'the implementation sees its assignment')
  const submitted = await tool({
    role: 'implementation',
    tool: 'handoff_submit_report',
    input: { report: completedReport },
  })
  assert.ok(submitted.ok, submitted.error?.message ?? '')
  return { reply: 'Done: index added.' }
}

const acceptingManager: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind !== 'report') return { reply: 'Noted.' }
  const reviewed = await tool({
    role: 'manager',
    tool: 'handoff_review',
    input: { id: handoff.handoffId, decision: 'accepted' },
  })
  assert.ok(reviewed.ok, reviewed.error?.message ?? '')
  return { reply: 'Accepted the handoff.' }
}

test('a dispatched handoff runs, reports, and returns to its Manager as a turn', async () => {
  const fixture = await createTempRepository()
  try {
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

    const runtime = createFakeRuntime({
      root,
      turns: { implementation: reportingImplementation, manager: acceptingManager },
    })
    const errors: string[] = []
    const coordinator = createHandoffCoordinator({
      root,
      runtime: runtime.port,
      intervalMs: 60_000,
      onError: (error) => errors.push(String(error)),
    })
    try {
      await settle({ kick: coordinator.kick })
    } finally {
      coordinator.close()
    }

    const details = await getHandoff({ root, handoffId })
    assert.deepEqual(errors, [])
    assert.equal(details.handoff.status, 'accepted')
    assert.equal(details.runs.length, 1)
    assert.equal(details.runs[0].status, 'completed')

    // The implementation conversation is new, deterministic, and was created as a Task.
    const expectedId = plannedConversationId({
      handoffId,
      assignmentCount: 0,
    }).conversationId
    assert.equal(details.runs[0].destinationConversationId, expectedId)
    const implementation = await getAgentConversation({ root, id: expectedId })
    assert.equal(implementation.typeId, 'task')
    const instructions = implementation.messages.find(
      (message) => message.handoff?.kind === 'instructions',
    )
    assert.ok(instructions, 'the instructions carry provenance')
    assert.match(instructions.text, /Agent Center handoff instructions/)

    const { report } = await getRunReport({ root, runId: details.runs[0].id })
    assert.equal(report?.outcome, 'completed')

    // The report reached the Manager exactly once, as a real turn with provenance.
    const toManager = runtime.sent.filter((item) => item.conversationId === manager.id)
    assert.equal(toManager.length, 1)
    assert.equal(toManager[0].handoff.kind, 'report')
    const managerThread = await getAgentConversation({ root, id: manager.id })
    const reportMessage = managerThread.messages.find(
      (message) => message.handoff?.kind === 'report',
    )
    assert.ok(reportMessage)
    assert.equal(reportMessage.role, 'user')
    assert.match(reportMessage.text, /Dashboard loads under one second/)

    // More cycles change nothing: delivery is idempotent.
    const again = createHandoffCoordinator({
      root,
      runtime: runtime.port,
      intervalMs: 60_000,
    })
    try {
      await settle({ kick: again.kick })
    } finally {
      again.close()
    }
    assert.equal(
      runtime.sent.filter((item) => item.conversationId === manager.id).length,
      1,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('a turn that ends without a report is asked once, then routed as a failure', async () => {
  const fixture = await createTempRepository()
  try {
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
    const runtime = createFakeRuntime({
      root,
      turns: {
        implementation: async () => ({ reply: 'I changed some things.' }),
        manager: async () => ({ reply: 'I will look into it.' }),
      },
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
    const kinds = runtime.sent.map((item) => item.handoff.kind)
    assert.deepEqual(kinds, ['instructions', 'report_request', 'failure'])
    const details = await getHandoff({ root, handoffId })
    assert.equal(details.runs[0].status, 'failed')
    assert.equal(details.handoff.status, 'failed')
    const managerThread = await getAgentConversation({ root, id: manager.id })
    const failure = managerThread.messages.find(
      (message) => message.handoff?.kind === 'failure',
    )
    assert.ok(failure)
    assert.match(failure.text, /without a report/i)
  } finally {
    await fixture.cleanup()
  }
})

test('revoking authorization stops a running implementation turn', async () => {
  const fixture = await createTempRepository()
  try {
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
    let implementationId = ''
    const runtime = createFakeRuntime({
      root,
      turns: {
        implementation: async ({ conversationId }) => {
          // The turn keeps running: the runtime reports the conversation busy.
          implementationId = conversationId
          runtime.busy.add(conversationId)
          return { reply: null }
        },
        manager: async () => ({ reply: 'Understood.' }),
      },
    })
    const coordinator = createHandoffCoordinator({
      root,
      runtime: runtime.port,
      intervalMs: 60_000,
    })
    try {
      await settle({ kick: coordinator.kick, cycles: 2 })
      assert.equal((await getHandoff({ root, handoffId })).runs[0].status, 'running')
      await revokeInitiativeAuthorization({
        root,
        initiativeId,
        input: { confirmHuman: true, actedBy: 'Jordan', reason: 'Stop.' },
        trustedHost: true,
      })
      await settle({ kick: coordinator.kick })
    } finally {
      coordinator.close()
    }
    assert.deepEqual(runtime.stopped, [implementationId])
    const run = (await getHandoff({ root, handoffId })).runs[0]
    assert.equal(run.status, 'interrupted')
    assert.match(run.failure ?? '', /revoked/)
    // The Manager hears about it without a new turn: the initiative is no longer executable.
    const managerThread = await getAgentConversation({ root, id: manager.id })
    const failure = managerThread.messages.find(
      (message) => message.handoff?.kind === 'failure',
    )
    assert.ok(failure)
    assert.equal(failure.role, 'agent')
    assert.equal(
      runtime.sent.filter((item) => item.conversationId === manager.id).length,
      0,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('handoff tools bind the caller: no impersonation, role mixing, or revoked access', async () => {
  const fixture = await createTempRepository()
  try {
    const { root } = fixture
    const { manager } = await setupManager({ root })
    const { manager: otherManager } = await setupManager({ root })
    const task = await createAgentConversation({ root, input: { typeId: 'task' } })
    const { initiativeId } = await authorizedInitiativeViaTools({
      root,
      managerId: manager.id,
    })

    // Another Manager cannot read or act on this Manager's initiative, even by id.
    const foreign = await callTool({
      root,
      conversationId: otherManager.id,
      role: 'manager',
      tool: 'initiative_get',
      input: { id: initiativeId },
    })
    assert.equal(foreign.ok, false)
    const foreignCreate = await callTool({
      root,
      conversationId: otherManager.id,
      role: 'manager',
      tool: 'handoff_create',
      input: { initiativeId, title: 'Sneak', revision },
    })
    assert.equal(foreignCreate.ok, false)

    // Tool inputs cannot name another conversation to act as.
    const named = await callTool({
      root,
      conversationId: manager.id,
      role: 'manager',
      tool: 'initiative_create',
      input: {
        managerConversationId: otherManager.id,
        title: 'X',
        objective: 'X.',
        scope: { scope: 'X.' },
      },
    })
    assert.equal(named.ok, false)

    // An implementation credential cannot use Manager tools.
    const crossRole = await callTool({
      root,
      conversationId: task.id,
      role: 'implementation',
      tool: 'handoff_dispatch',
      input: { id: initiativeId },
    })
    assert.equal(crossRole.ok, false)
    assert.match(crossRole.error?.message ?? '', /cannot create, dispatch, or review/)

    // A conversation with no run in progress cannot submit a report.
    const report = await callTool({
      root,
      conversationId: task.id,
      role: 'implementation',
      tool: 'handoff_submit_report',
      input: { report: completedReport },
    })
    assert.equal(report.ok, false)

    // There is no tool that authorizes or resumes.
    const authorize = await callTool({
      root,
      conversationId: manager.id,
      role: 'manager',
      tool: 'initiative_authorize',
      input: { id: initiativeId },
    })
    assert.equal(authorize.ok, false)

    // An archived Manager cannot coordinate, even with a credential it still holds.
    await updateAgentConversationInbox({ root, id: manager.id, action: 'archive' })
    const afterArchive = await callTool({
      root,
      conversationId: manager.id,
      role: 'manager',
      tool: 'handoff_create',
      input: { initiativeId, title: 'Late', revision },
    })
    assert.equal(afterArchive.ok, false)
    assert.match(afterArchive.error?.message ?? '', /archived/i)

    // A revoked credential stops working at once.
    const issued = issueHandoffCredential({
      root,
      conversationId: otherManager.id,
      role: 'manager',
    })
    const token = readFileSync(issued!.file, 'utf8').trim()
    assert.equal(
      verifyHandoffCredential({ root, token }).caller?.conversationId,
      otherManager.id,
    )
    revokeHandoffCredentials({ root, conversationId: otherManager.id })
    assert.equal(verifyHandoffCredential({ root, token }).caller, null)
    const { response } = await executeHandoffTool({
      root,
      credential: token,
      tool: 'initiative_list',
      input: {},
    })
    assert.equal(response.ok, false)
    // A credential is bound to its project root too.
    const fresh = issueHandoffCredential({
      root,
      conversationId: otherManager.id,
      role: 'manager',
    })
    const freshToken = readFileSync(fresh!.file, 'utf8').trim()
    assert.equal(
      verifyHandoffCredential({ root: `${root}-other`, token: freshToken }).caller,
      null,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('a run waiting on the user is mirrored on the handoff and the Manager is told', async () => {
  const fixture = await createTempRepository()
  try {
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
    let implementationId = ''
    const runtime = createFakeRuntime({
      root,
      turns: {
        implementation: async ({ conversationId }) => {
          // The agent asked for permission to run a tool and waits for the user.
          implementationId = conversationId
          runtime.busy.add(conversationId)
          runtime.waiting.set(conversationId, { id: 'approval', title: 'Run a command' })
          return { reply: null }
        },
        manager: async () => ({ reply: 'Noted.' }),
      },
    })
    const coordinator = createHandoffCoordinator({
      root,
      runtime: runtime.port,
      intervalMs: 60_000,
    })
    try {
      await settle({ kick: coordinator.kick, cycles: 3 })
      assert.equal(
        (await getHandoff({ root, handoffId })).handoff.status,
        'clarification_required',
      )
      // The user answers; the turn goes on.
      runtime.waiting.delete(implementationId)
      await settle({ kick: coordinator.kick, cycles: 2 })
      assert.equal((await getHandoff({ root, handoffId })).handoff.status, 'implementing')
      runtime.busy.delete(implementationId)
    } finally {
      coordinator.close()
    }
    const managerThread = await getAgentConversation({ root, id: manager.id })
    const notices = managerThread.messages
      .filter((message) => message.handoff?.kind === 'notices')
      .map((message) => message.text)
      .join('\n')
    assert.match(notices, /waiting for the user/)
  } finally {
    await fixture.cleanup()
  }
})
