import assert from 'node:assert/strict'
import test, { before } from 'node:test'

import { getHandoff } from '../src/modules/handoffs/core/handoffs/handoffs'
import { getHandoffOverview } from '../src/modules/handoffs/core/handoffOverview/handoffOverview'
import { getHandoffView } from '../src/modules/handoffs/core/handoffViews/handoffViews'
import { handoffAttention } from '../src/modules/handoffs/core/handoffAttention/handoffAttention'
import { listInitiativeHistory } from '../src/modules/handoffs/core/initiatives/initiatives'
import { revokeInitiativeAuthorization } from '../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import { createHandoffCoordinator } from '../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import {
  authorizedInitiativeViaTools,
  callTool,
  completedReport,
  configureTestCredentials,
  createAndDispatch,
  createFakeRuntime,
  settle,
  setupManager,
  type ScriptedTurn,
} from './helpers/fakeHandoffRuntime'
import { createTempRepository } from './helpers/fixtures'

/**
 * Phase 6: a privileged provider permission is the user's on its own. It must
 * count as attention even while the same run's routine question is with the
 * Manager, clear when the user answers it, and never be answerable by a
 * Manager tool.
 */

before(async () => {
  await configureTestCredentials()
})

const APPROVAL = { id: 'approval-1', title: 'Run npm install' }

test('attention lists a pending permission on its own, whatever the clarification state', () => {
  const handoff = { status: 'clarification_required' as const, attentionReason: null }
  const base = { handoff, initiativeStatus: 'active' as const }
  // A routine question with the Manager alone is not attention.
  assert.deepEqual(
    handoffAttention({ ...base, clarificationStatus: 'awaiting_manager' }).attentions,
    [],
  )
  // A permission without any clarification is one entry, of its own kind.
  assert.deepEqual(
    handoffAttention({ ...base, permissionPending: true }).attentions.map(
      (entry) => entry.kind,
    ),
    ['permission'],
  )
  // While the Manager handles a question, the permission still counts.
  assert.deepEqual(
    handoffAttention({
      ...base,
      clarificationStatus: 'awaiting_manager',
      permissionPending: true,
    }).attentions.map((entry) => entry.kind),
    ['permission'],
  )
  assert.deepEqual(
    handoffAttention({
      ...base,
      clarificationStatus: 'answered',
      permissionPending: true,
    }).attentions.map((entry) => entry.kind),
    ['permission'],
  )
  // An escalated decision and a permission are two actions, never merged.
  assert.deepEqual(
    handoffAttention({
      ...base,
      clarificationStatus: 'awaiting_user',
      permissionPending: true,
    }).attentions.map((entry) => entry.kind),
    ['permission', 'decision'],
  )
  // A permission is still the user's after the initiative stops.
  assert.deepEqual(
    handoffAttention({
      handoff,
      initiativeStatus: 'cancelled',
      permissionPending: true,
    }).attentions.map((entry) => entry.kind),
    ['permission'],
  )
})

async function scenario(props: { implementation: ScriptedTurn; manager: ScriptedTurn }) {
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
  const runtime = createFakeRuntime({
    root,
    turns: { implementation: props.implementation, manager: props.manager },
  })
  const coordinator = createHandoffCoordinator({
    root,
    runtime: runtime.port,
    intervalMs: 60_000,
    onError: () => undefined,
  })
  const counts = async () => {
    const overview = await getHandoffOverview({ root })
    const view = await getHandoffView({ root, handoffId })
    return {
      summary: overview.summary.attention,
      kinds: view.attentions.map((entry) => entry.kind),
      listed: overview.initiatives
        .flatMap((item) => item.handoffs)
        .map((item) => item.attentions.map((entry) => entry.kind)),
      filtered: (await getHandoffOverview({ root, query: { filter: 'attention' } }))
        .initiatives.length,
      clarification: view.clarifications.at(-1)?.status ?? null,
    }
  }
  return {
    root,
    manager,
    initiativeId,
    handoffId,
    runtime,
    coordinator,
    counts,
    cleanup: async () => {
      runtime.busy.clear()
      coordinator.close()
      await fixture.cleanup()
    },
  }
}

/**
 * Asks the Manager through the tool and keeps its turn going, then the
 * provider asks the user for a permission in the same live turn.
 */
function askingThenPermission(state: { conversationId: string }): ScriptedTurn {
  return async ({ handoff, tool, conversationId }) => {
    if (handoff.kind === 'instructions') {
      state.conversationId = conversationId
      const asked = await tool({
        role: 'implementation',
        tool: 'handoff_request_clarification',
        input: { question: 'Which package manager should I use?' },
      })
      assert.ok(asked.ok, asked.error?.message ?? '')
      return { reply: null }
    }
    if (handoff.kind === 'clarification_response') {
      const submitted = await tool({
        role: 'implementation',
        tool: 'handoff_submit_report',
        input: { report: completedReport },
      })
      assert.ok(submitted.ok, submitted.error?.message ?? '')
      return { reply: 'Done.' }
    }
    return { reply: 'Nothing to do.' }
  }
}

const idleManager: ScriptedTurn = async () => ({ reply: 'Looking into it.' })

const escalatingManager: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind !== 'clarification_request' || handoff.stage !== 'question')
    return { reply: 'Noted.' }
  const escalated = await tool({
    role: 'manager',
    tool: 'handoff_clarification_escalate',
    input: {
      clarificationId: handoff.clarificationId,
      reason: 'The package manager is a team-wide choice.',
      recommendation: 'npm',
      alternatives: ['npm', 'pnpm'],
    },
  })
  assert.ok(escalated.ok, escalated.error?.message ?? '')
  return { reply: 'Escalated.' }
}

/** Puts the implementation's live turn into the fake runtime's waiting state. */
function holdTurn(props: {
  runtime: ReturnType<typeof createFakeRuntime>
  conversationId: string
}): void {
  props.runtime.busy.add(props.conversationId)
  props.runtime.waiting.set(props.conversationId, APPROVAL)
}

test('a permission while a routine question is with the Manager counts at once and clears on resolution', async () => {
  const state = { conversationId: '' }
  const s = await scenario({
    implementation: askingThenPermission(state),
    manager: idleManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 2 })
    holdTurn({ runtime: s.runtime, conversationId: state.conversationId })
    await settle({ kick: s.coordinator.kick, cycles: 3 })
    let counts = await s.counts()
    assert.equal(counts.clarification, 'awaiting_manager')
    assert.deepEqual(counts.kinds, ['permission'])
    assert.equal(counts.summary, 1, 'the JavaScript and SQL forms agree')
    assert.deepEqual(counts.listed, [['permission']])
    assert.equal(counts.filtered, 1)

    // The Manager has no tool that answers a permission.
    const forged = await callTool({
      root: s.root,
      conversationId: s.manager.id,
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: { clarificationId: APPROVAL.id, answer: 'Approve it.' },
    })
    assert.equal(forged.ok, false)
    assert.ok(s.runtime.waiting.has(state.conversationId), 'it still waits for the user')

    // The user answers the permission first; the question is still the Manager's.
    s.runtime.waiting.delete(state.conversationId)
    await settle({ kick: s.coordinator.kick, cycles: 2 })
    counts = await s.counts()
    assert.equal(counts.clarification, 'awaiting_manager')
    assert.deepEqual(counts.kinds, [])
    assert.equal(counts.summary, 0)
    const events = (
      await listInitiativeHistory({
        root: s.root,
        initiativeId: s.initiativeId,
        limit: 200,
      })
    ).events
      .filter((event) => event.handoffId === s.handoffId)
      .map((event) => event.type)
    assert.equal(events.filter((type) => type === 'permission_requested').length, 1)
    assert.equal(events.filter((type) => type === 'permission_resolved').length, 1)
  } finally {
    await s.cleanup()
  }
})

test('an escalated decision and a permission are two independent actions', async () => {
  const state = { conversationId: '' }
  const s = await scenario({
    implementation: askingThenPermission(state),
    manager: escalatingManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 1 })
    holdTurn({ runtime: s.runtime, conversationId: state.conversationId })
    await settle({ kick: s.coordinator.kick, cycles: 4 })
    let counts = await s.counts()
    assert.equal(counts.clarification, 'awaiting_user')
    assert.deepEqual(counts.kinds, ['permission', 'decision'])
    assert.equal(counts.summary, 2)

    // The turn ends: the permission goes with it, the decision stays.
    s.runtime.waiting.delete(state.conversationId)
    s.runtime.busy.delete(state.conversationId)
    await settle({ kick: s.coordinator.kick, cycles: 2 })
    counts = await s.counts()
    assert.deepEqual(counts.kinds, ['decision'])
    assert.equal(counts.summary, 1)
  } finally {
    await s.cleanup()
  }
})

test('revoking while both are pending stops the run and leaves no active attention behind', async () => {
  const state = { conversationId: '' }
  const s = await scenario({
    implementation: askingThenPermission(state),
    manager: idleManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 2 })
    holdTurn({ runtime: s.runtime, conversationId: state.conversationId })
    await settle({ kick: s.coordinator.kick, cycles: 2 })
    assert.equal((await s.counts()).summary, 1)
    await revokeInitiativeAuthorization({
      root: s.root,
      initiativeId: s.initiativeId,
      input: { confirmHuman: true, actedBy: 'Jordan', reason: 'Stop.' },
      trustedHost: true,
    })
    // While the runtime still holds the request, the user can still see it.
    await settle({ kick: s.coordinator.kick, cycles: 1 })
    s.runtime.waiting.delete(state.conversationId)
    s.runtime.busy.delete(state.conversationId)
    await settle({ kick: s.coordinator.kick, cycles: 4 })
    const details = await getHandoff({ root: s.root, handoffId: s.handoffId })
    assert.notEqual(details.runs[0].status, 'running')
    // Revocation interrupts the run, so the handoff may report that failure;
    // the permission itself is gone with the run that asked for it.
    const counts = await s.counts()
    assert.equal(counts.kinds.includes('permission'), false)
    assert.equal(counts.summary, counts.kinds.length + 1, 'plus the reauthorization')
  } finally {
    await s.cleanup()
  }
})

test('in a shared checkout a live provider question stays with the user instead of reaching the Manager', async () => {
  let implementationId = ''
  const nativeQuestion: ScriptedTurn = async ({ conversationId }) => {
    implementationId = conversationId
    return { reply: null }
  }
  const s = await scenario({ implementation: nativeQuestion, manager: idleManager })
  // The Manager and the implementation would run in one checkout.
  s.runtime.port.sharesWorkspace = async () => true
  try {
    await settle({ kick: s.coordinator.kick, cycles: 1 })
    s.runtime.busy.add(implementationId)
    s.runtime.waiting.set(implementationId, {
      id: 'native-1',
      questions: [{ id: 'q1', question: 'Which counter names?' }],
    })
    await settle({ kick: s.coordinator.kick, cycles: 3 })
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.equal(view.clarifications.length, 0, 'nothing was routed to the Manager')
    assert.equal(
      s.runtime.sent.filter((item) => item.handoff.kind === 'clarification_request')
        .length,
      0,
    )
    assert.equal(view.handoff.status, 'clarification_required')
    assert.deepEqual(
      view.attentions.map((entry) => entry.kind),
      ['clarification'],
      'the user is told the question waits for them',
    )
  } finally {
    await s.cleanup()
  }
})

test('idle coordinator cycles over an unchanged waiting run record nothing new', async () => {
  const state = { conversationId: '' }
  const s = await scenario({
    implementation: askingThenPermission(state),
    manager: idleManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 2 })
    holdTurn({ runtime: s.runtime, conversationId: state.conversationId })
    await settle({ kick: s.coordinator.kick, cycles: 3 })
    const history = async () =>
      (
        await listInitiativeHistory({
          root: s.root,
          initiativeId: s.initiativeId,
          limit: 500,
        })
      ).events.length
    const before = await history()
    const sent = s.runtime.sent.length
    // A question with the Manager and a permission with the user: nothing changes.
    await settle({ kick: s.coordinator.kick, cycles: 25 })
    assert.equal(await history(), before, 'no event is written for an unchanged state')
    assert.equal(s.runtime.sent.length, sent, 'no turn is started or repeated')
  } finally {
    await s.cleanup()
  }
})
