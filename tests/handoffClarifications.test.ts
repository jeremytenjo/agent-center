import assert from 'node:assert/strict'
import test, { before } from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  authorizeInitiative,
  pauseInitiative,
  resumeInitiative,
  revokeInitiativeAuthorization,
} from '../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import { decideClarification } from '../src/modules/handoffs/core/handoffClarifications/answerClarification/answerClarification'
import { MAX_CLARIFICATIONS_PER_RUN } from '../src/modules/handoffs/core/handoffClarifications/clarificationGuards/clarificationGuards'
import { getClarification } from '../src/modules/handoffs/core/handoffClarifications/clarificationQueries'
import { getHandoff } from '../src/modules/handoffs/core/handoffs/handoffs'
import { getHandoffOverview } from '../src/modules/handoffs/core/handoffOverview/handoffOverview'
import { getHandoffView } from '../src/modules/handoffs/core/handoffViews/handoffViews'
import { requestInitiativeAuthorization } from '../src/modules/handoffs/core/initiatives/initiatives'
import { createHandoffCoordinator } from '../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import type { ConversationHandoffMarker } from '../src/schemas/handoff.schema'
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
 * Phase 5: Manager-mediated clarification. Every flow runs the real handoff
 * core, tools, and coordinator against a deterministic runtime; the agents'
 * turns are scripted and call the real tools with their real credentials.
 */

before(async () => {
  await configureTestCredentials()
})

const QUESTION = 'Which index name should I use for the events table?'
const OPTIONS = [{ label: 'idx_events_time' }, { label: 'events_project_time' }]

/** Asks through the handoff tool on its instructions; reports once the answer arrives. */
const askingImplementation: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind === 'instructions') {
    const asked = await tool({
      role: 'implementation',
      tool: 'handoff_request_clarification',
      input: { question: QUESTION, options: OPTIONS },
    })
    assert.ok(asked.ok, asked.error?.message ?? '')
    return { reply: 'Asked the Manager; ending my turn.' }
  }
  if (handoff.kind === 'clarification_response') {
    const submitted = await tool({
      role: 'implementation',
      tool: 'handoff_submit_report',
      input: { report: completedReport },
    })
    assert.ok(submitted.ok, submitted.error?.message ?? '')
    return { reply: 'Done with the Manager’s answer.' }
  }
  return { reply: 'Nothing to do.' }
}

/** Answers questions from scope, then accepts the report with a structured review. */
const answeringManager: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind === 'clarification_request') {
    const responded = await tool({
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: {
        clarificationId: handoff.clarificationId,
        answer: 'Use events_project_time; it matches the naming in db/indexes.sql.',
        choice: 'events_project_time',
      },
    })
    assert.ok(responded.ok, responded.error?.message ?? '')
    return { reply: 'Answered.' }
  }
  if (handoff.kind === 'report') {
    const reviewed = await tool({
      role: 'manager',
      tool: 'handoff_review',
      input: {
        id: handoff.handoffId,
        decision: 'accepted',
        criteria: [
          {
            criterion: 'Dashboard loads under one second',
            status: 'met',
            evidence: '0.4s locally',
            source: 'agent_reported',
          },
        ],
        verificationGaps: ['No runtime-recorded timing.'],
      },
    })
    assert.ok(reviewed.ok, reviewed.error?.message ?? '')
    return { reply: 'Accepted.' }
  }
  return { reply: 'Noted.' }
}

const idleManager: ScriptedTurn = async () => ({ reply: 'Looking into it.' })

async function scenario(props: {
  implementation: ScriptedTurn
  manager: ScriptedTurn
  limits?: Record<string, number>
}) {
  const fixture = await createTempRepository()
  const { root } = fixture
  const { manager } = await setupManager({ root })
  const { initiativeId } = await authorizedInitiativeViaTools({
    root,
    managerId: manager.id,
    ...(props.limits ? { limits: props.limits } : {}),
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
  const errors: string[] = []
  const coordinator = createHandoffCoordinator({
    root,
    runtime: runtime.port,
    intervalMs: 60_000,
    onError: (error) => errors.push(String(error)),
  })
  return {
    fixture,
    root,
    manager,
    initiativeId,
    handoffId,
    runtime,
    coordinator,
    errors,
    cleanup: async () => {
      coordinator.close()
      await fixture.cleanup()
    },
  }
}

const markersTo = (
  sent: { conversationId: string; handoff: ConversationHandoffMarker }[],
  kind: ConversationHandoffMarker['kind'],
) => sent.filter((item) => item.handoff.kind === kind)

test('Workflow A: a routine question reaches the Manager, its answer resumes the same run, and the report is accepted', async () => {
  const s = await scenario({
    implementation: askingImplementation,
    manager: answeringManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 10 })
    assert.deepEqual(s.errors, [])
    const details = await getHandoff({ root: s.root, handoffId: s.handoffId })
    assert.equal(details.handoff.status, 'accepted')
    // One attempt: the clarification did not start a new run or a revision.
    assert.equal(details.runs.length, 1)
    assert.equal(details.revisions.length, 1)
    assert.equal(details.runs[0].status, 'completed')

    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.equal(view.clarifications.length, 1)
    const [clarification] = view.clarifications
    assert.equal(clarification.status, 'resolved')
    assert.equal(clarification.runId, details.runs[0].id)
    assert.equal(clarification.question, QUESTION)
    assert.equal(clarification.response?.respondedBy.kind, 'manager')
    assert.equal(clarification.response?.choice, 'events_project_time')
    assert.equal(view.reviews.length, 1)
    assert.equal(view.reviews[0].runId, details.runs[0].id)
    assert.deepEqual(view.reviews[0].verificationGaps, ['No runtime-recorded timing.'])

    // The Manager got the question as a turn with usable context, once.
    const requests = markersTo(s.runtime.sent, 'clarification_request')
    assert.equal(requests.length, 1)
    assert.equal(requests[0].conversationId, s.manager.id)
    const managerThread = await getAgentConversation({ root: s.root, id: s.manager.id })
    const request = managerThread.messages.find(
      (message) =>
        (message.handoff as { kind?: string } | undefined)?.kind ===
        'clarification_request',
    )
    assert.ok(request?.text.includes(QUESTION))
    assert.ok(request?.text.includes(clarification.id))
    assert.ok(request?.text.includes('Authorized scope (version 1)'))

    // The answer reached the implementation as a continuation, marked as the Manager's.
    const responses = markersTo(s.runtime.sent, 'clarification_response')
    assert.equal(responses.length, 1)
    assert.equal(responses[0].conversationId, details.runs[0].destinationConversationId)
    const implementation = await getAgentConversation({
      root: s.root,
      id: details.runs[0].destinationConversationId,
    })
    const answer = implementation.messages.find(
      (message) =>
        (message.handoff as { kind?: string } | undefined)?.kind ===
        'clarification_response',
    )
    assert.ok(
      answer?.text.includes(
        'The Manager conversation wrote this answer; the user did not type it.',
      ),
    )
    assert.ok(answer?.text.includes('events_project_time'))
  } finally {
    await s.cleanup()
  }
})

test('autonomous clarification states are waiting, not attention; the handoff shows who it waits on', async () => {
  const s = await scenario({ implementation: askingImplementation, manager: idleManager })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 5 })
    const details = await getHandoff({ root: s.root, handoffId: s.handoffId })
    assert.equal(details.handoff.status, 'clarification_required')
    // The run waits for the answer; it is not settled, asked for a report, or failed.
    assert.equal(details.runs[0].status, 'running')
    assert.equal(details.runs[0].reportRequestedAt, null)
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.equal(view.attention, null)
    assert.match(view.waiting?.reason ?? '', /Manager to answer/)
    const overview = await getHandoffOverview({ root: s.root })
    assert.equal(overview.summary.attention, 0)
    assert.equal(overview.initiatives[0].handoffs[0].attention, null)
    // Delivered once, even over repeated cycles while the Manager has not answered.
    assert.equal(markersTo(s.runtime.sent, 'clarification_request').length, 1)
  } finally {
    await s.cleanup()
  }
})

test('Workflow B: an escalated decision needs the user once, comes back to the Manager, and resumes the run', async () => {
  let decided = false
  const escalatingManager: ScriptedTurn = async ({ handoff, tool }) => {
    if (handoff.kind !== 'clarification_request') return { reply: 'Noted.' }
    if (handoff.stage === 'question') {
      const escalated = await tool({
        role: 'manager',
        tool: 'handoff_clarification_escalate',
        input: {
          clarificationId: handoff.clarificationId,
          reason: 'The index name is part of a public migration contract.',
          recommendation: 'events_project_time',
          alternatives: ['idx_events_time', 'events_project_time'],
          tradeoffs: 'Renaming later needs a migration.',
        },
      })
      assert.ok(escalated.ok, escalated.error?.message ?? '')
      // A question waiting for the user cannot be answered yet.
      const early = await tool({
        role: 'manager',
        tool: 'handoff_clarification_respond',
        input: { clarificationId: handoff.clarificationId, answer: 'Guessing.' },
      })
      assert.equal(early.ok, false)
      return { reply: 'Escalated.' }
    }
    decided = true
    assert.match(
      (await getAgentConversation({ root: s.root, id: s.manager.id })).messages.at(-1)
        ?.text ?? '',
      /idx_events_time/,
    )
    const responded = await tool({
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: {
        clarificationId: handoff.clarificationId,
        answer: 'Use idx_events_time, as the user decided.',
      },
    })
    assert.ok(responded.ok, responded.error?.message ?? '')
    return { reply: 'Answered from the decision.' }
  }
  const s = await scenario({
    implementation: askingImplementation,
    manager: escalatingManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 5 })
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    const [clarification] = view.clarifications
    assert.equal(clarification.status, 'awaiting_user')
    assert.equal(view.attention?.kind, 'decision')
    // One decision is one attention item, not one for the question and one for the decision.
    assert.equal((await getHandoffOverview({ root: s.root })).summary.attention, 1)

    // Only the trusted desktop host decides; a name in a body is not proof.
    await assert.rejects(
      decideClarification({
        root: s.root,
        clarificationId: clarification.id,
        input: { decidedBy: 'Someone', confirmHuman: true, choice: 'idx_events_time' },
        trustedHost: false,
      }),
    )
    await assert.rejects(
      decideClarification({
        root: s.root,
        clarificationId: clarification.id,
        input: { decidedBy: 'Jordan', confirmHuman: true, choice: 'not offered' },
        trustedHost: true,
      }),
      /alternatives/,
    )
    await decideClarification({
      root: s.root,
      clarificationId: clarification.id,
      input: { decidedBy: 'Jordan', confirmHuman: true, choice: 'idx_events_time' },
      trustedHost: true,
    })
    // A second decision is rejected.
    await assert.rejects(
      decideClarification({
        root: s.root,
        clarificationId: clarification.id,
        input: { decidedBy: 'Jordan', confirmHuman: true, choice: 'events_project_time' },
        trustedHost: true,
      }),
      /already recorded/,
    )
    await settle({ kick: s.coordinator.kick, cycles: 8 })
    assert.ok(decided, 'the decision reached the Manager as a turn')
    const after = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.equal(after.clarifications[0].status, 'resolved')
    assert.equal(after.clarifications[0].decision?.decidedBy.name, 'Jordan')
    assert.equal(after.clarifications[0].decision?.decidedBy.trusted, true)
    assert.equal(after.clarifications[0].response?.respondedBy.kind, 'manager')
    assert.equal(after.handoff.status, 'awaiting_review')
    assert.equal(after.attention, null)
    assert.equal(after.runs.length, 1)
    const responses = markersTo(s.runtime.sent, 'clarification_response')
    assert.equal(responses.length, 1)
    assert.equal((responses[0].handoff as { decided?: boolean }).decided, true)
  } finally {
    await s.cleanup()
  }
})

test('a decision that expands scope waits for a new authorization before the answer can resume work', async () => {
  let reminders = 0
  const scopingManager: ScriptedTurn = async ({ handoff, message, tool }) => {
    if (handoff.kind !== 'clarification_request') return { reply: 'Noted.' }
    if (handoff.stage === 'question') {
      await tool({
        role: 'manager',
        tool: 'handoff_clarification_escalate',
        input: {
          clarificationId: handoff.clarificationId,
          reason: 'Partitioning the table is outside the authorized scope.',
          alternatives: ['Index only', 'Partition the table'],
          scopeExpansion: true,
        },
      })
      return { reply: 'Escalated.' }
    }
    if (!message.includes('since authorized scope version')) {
      const revised = await tool({
        role: 'manager',
        tool: 'initiative_revise_scope',
        input: {
          id: s.initiativeId,
          expectedScopeVersion: 1,
          reason: 'The user chose partitioning.',
          scope: {
            scope: 'Optimize dashboard queries, including partitioning events.',
            requirements: ['Add indexes', 'Partition events'],
            acceptanceCriteria: ['Dashboard loads under one second'],
          },
        },
      })
      assert.ok(revised.ok, revised.error?.message ?? '')
      // Until the user authorizes the new scope, the answer cannot be recorded.
      const blocked = await tool({
        role: 'manager',
        tool: 'handoff_clarification_respond',
        input: { clarificationId: handoff.clarificationId, answer: 'Partition it.' },
      })
      assert.equal(blocked.ok, false)
      assert.match(blocked.error?.message ?? '', /authorize/)
      return { reply: 'Asked for a new authorization.' }
    }
    reminders += 1
    const responded = await tool({
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: {
        clarificationId: handoff.clarificationId,
        answer: 'Partition events by month.',
      },
    })
    assert.ok(responded.ok, responded.error?.message ?? '')
    return { reply: 'Answered under scope version 2.' }
  }
  const s = await scenario({
    implementation: askingImplementation,
    manager: scopingManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 5 })
    const [clarification] = (
      await getHandoffView({ root: s.root, handoffId: s.handoffId })
    ).clarifications
    await decideClarification({
      root: s.root,
      clarificationId: clarification.id,
      input: { decidedBy: 'Jordan', confirmHuman: true, choice: 'Partition the table' },
      trustedHost: true,
    })
    await settle({ kick: s.coordinator.kick, cycles: 5 })
    assert.equal(markersTo(s.runtime.sent, 'clarification_response').length, 0)
    assert.equal(
      (await getClarification({ root: s.root, clarificationId: clarification.id }))
        .clarification.status,
      'awaiting_manager',
    )
    await requestInitiativeAuthorization({
      root: s.root,
      initiativeId: s.initiativeId,
      expectedScopeVersion: 2,
    }).catch(() => undefined)
    await authorizeInitiative({
      root: s.root,
      initiativeId: s.initiativeId,
      input: { confirmHuman: true, authorizedBy: 'Jordan', expectedScopeVersion: 2 },
      trustedHost: true,
    })
    await settle({ kick: s.coordinator.kick, cycles: 8 })
    assert.equal(reminders, 1, 'the Manager is reminded once after the authorization')
    const after = await getClarification({
      root: s.root,
      clarificationId: clarification.id,
    })
    assert.equal(after.clarification.status, 'resolved')
    assert.equal(after.clarification.response?.scopeVersion, 2)
  } finally {
    await s.cleanup()
  }
})

test('Workflow C: a privileged permission stays with the user and never becomes a clarification', async () => {
  let implementationId = ''
  const permissionImplementation: ScriptedTurn = async ({ conversationId }) => {
    implementationId = conversationId
    s.runtime.busy.add(conversationId)
    s.runtime.waiting.set(conversationId, { id: 'approval-1', title: 'Run rm -rf build' })
    return { reply: null }
  }
  const s = await scenario({
    implementation: permissionImplementation,
    manager: idleManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 4 })
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.equal(view.handoff.status, 'clarification_required')
    assert.equal(view.clarifications.length, 0)
    assert.equal(view.attention?.kind, 'permission')
    assert.equal(markersTo(s.runtime.sent, 'clarification_request').length, 0)
    // The Manager has no tool that answers it; a made-up clarification id is not found.
    const forged = await callTool({
      root: s.root,
      conversationId: s.manager.id,
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: {
        clarificationId: '00000000-0000-4000-8000-000000000000',
        answer: 'Approve it.',
      },
    })
    assert.equal(forged.ok, false)
    assert.ok(
      s.runtime.waiting.has(implementationId),
      'the permission still waits for the user',
    )
  } finally {
    s.runtime.busy.clear()
    await s.cleanup()
  }
})

test('a provider question is routed to the Manager and answered in place; a user who answers first wins', async () => {
  const questionImplementation: ScriptedTurn = async ({ conversationId, handoff }) => {
    if (handoff.kind !== 'instructions') return { reply: 'ok' }
    s.runtime.busy.add(conversationId)
    s.runtime.waiting.set(conversationId, {
      id: 'question-1',
      questions: [{ id: 'q1', question: QUESTION, options: OPTIONS }],
    })
    return { reply: null }
  }
  const s = await scenario({
    implementation: questionImplementation,
    manager: answeringManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 6 })
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    const [clarification] = view.clarifications
    assert.equal(clarification.source, 'runtime_question')
    assert.equal(clarification.runtimeQuestionId, 'question-1')
    assert.equal(clarification.status, 'resolved')
    // The exact pending question got the Manager's choice, once.
    assert.equal(s.runtime.answered.length, 1)
    assert.equal(s.runtime.answered[0].questionId, 'question-1')
    const answer = s.runtime.answered[0].answer as {
      answers: { id: string; selected: string[]; custom?: string }[]
    }
    assert.equal(answer.answers[0].id, 'q1')
    assert.deepEqual(answer.answers[0].selected, ['events_project_time'])
    assert.match(answer.answers[0].custom ?? '', /answered by the Manager/)
    // No continuation turn: the live turn received the answer.
    assert.equal(markersTo(s.runtime.sent, 'clarification_response').length, 0)
    assert.equal(view.runs.length, 1)
  } finally {
    s.runtime.busy.clear()
    await s.cleanup()
  }
})

test('a provider question answered by the user before the Manager expires, and the late Manager answer is rejected', async () => {
  let implementationId = ''
  const questionImplementation: ScriptedTurn = async ({ conversationId, handoff }) => {
    if (handoff.kind !== 'instructions') return { reply: 'ok' }
    implementationId = conversationId
    s.runtime.busy.add(conversationId)
    s.runtime.waiting.set(conversationId, {
      id: 'question-2',
      questions: [{ id: 'q1', question: QUESTION }],
    })
    return { reply: null }
  }
  const s = await scenario({
    implementation: questionImplementation,
    manager: idleManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 4 })
    const [clarification] = (
      await getHandoffView({ root: s.root, handoffId: s.handoffId })
    ).clarifications
    assert.equal(clarification.status, 'awaiting_manager')
    // The user answers in the implementation conversation first.
    s.runtime.waiting.delete(implementationId)
    await settle({ kick: s.coordinator.kick, cycles: 2 })
    const expired = await getClarification({
      root: s.root,
      clarificationId: clarification.id,
    })
    assert.equal(expired.clarification.status, 'expired')
    assert.equal(
      (await getHandoff({ root: s.root, handoffId: s.handoffId })).handoff.status,
      'implementing',
    )
    const late = await callTool({
      root: s.root,
      conversationId: s.manager.id,
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: { clarificationId: clarification.id, answer: 'Too late.' },
    })
    assert.equal(late.ok, false)
    assert.equal(s.runtime.answered.length, 0)
  } finally {
    s.runtime.busy.clear()
    await s.cleanup()
  }
})

test('Workflow E: revoking authorization during a clarification stops the run and no answer restarts it', async () => {
  const s = await scenario({ implementation: askingImplementation, manager: idleManager })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 4 })
    const [clarification] = (
      await getHandoffView({ root: s.root, handoffId: s.handoffId })
    ).clarifications
    assert.equal(clarification.status, 'awaiting_manager')
    await revokeInitiativeAuthorization({
      root: s.root,
      initiativeId: s.initiativeId,
      input: { confirmHuman: true, actedBy: 'Jordan', reason: 'Stop.' },
      trustedHost: true,
    })
    const rejected = await callTool({
      root: s.root,
      conversationId: s.manager.id,
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: { clarificationId: clarification.id, answer: 'Carry on.' },
    })
    assert.equal(rejected.ok, false)
    await settle({ kick: s.coordinator.kick, cycles: 4 })
    const details = await getHandoff({ root: s.root, handoffId: s.handoffId })
    assert.equal(details.runs[0].status, 'interrupted')
    const settled = await getClarification({
      root: s.root,
      clarificationId: clarification.id,
    })
    assert.equal(settled.clarification.status, 'cancelled')
    assert.equal(settled.clarification.question, QUESTION, 'history keeps the question')
    assert.equal(markersTo(s.runtime.sent, 'clarification_response').length, 0)
  } finally {
    await s.cleanup()
  }
})

test('pausing keeps a recorded answer; it is delivered only after resume', async () => {
  let paused = false
  const pausingManager: ScriptedTurn = async (args) => {
    const result = await answeringManager(args)
    if (args.handoff.kind === 'clarification_request' && !paused) {
      paused = true
      await pauseInitiative({
        root: s.root,
        initiativeId: s.initiativeId,
        input: { confirmHuman: true, actedBy: 'Jordan' },
        trustedHost: true,
      })
    }
    return result
  }
  const s = await scenario({
    implementation: askingImplementation,
    manager: pausingManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 5 })
    const [clarification] = (
      await getHandoffView({ root: s.root, handoffId: s.handoffId })
    ).clarifications
    assert.equal(clarification.status, 'answered')
    assert.equal(markersTo(s.runtime.sent, 'clarification_response').length, 0)
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.match(view.waiting?.reason ?? '', /paused/)
    await resumeInitiative({
      root: s.root,
      initiativeId: s.initiativeId,
      input: { confirmHuman: true, actedBy: 'Jordan' },
      trustedHost: true,
    })
    await settle({ kick: s.coordinator.kick, cycles: 6 })
    assert.equal(markersTo(s.runtime.sent, 'clarification_response').length, 1)
    assert.equal(
      (await getClarification({ root: s.root, clarificationId: clarification.id }))
        .clarification.status,
      'resolved',
    )
  } finally {
    await s.cleanup()
  }
})

test('identity: implementation agents cannot answer, other Managers cannot see, and runs without work cannot ask', async () => {
  const s = await scenario({ implementation: askingImplementation, manager: idleManager })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 4 })
    const details = await getHandoff({ root: s.root, handoffId: s.handoffId })
    const implementationId = details.runs[0].destinationConversationId
    const [clarification] = (
      await getHandoffView({ root: s.root, handoffId: s.handoffId })
    ).clarifications
    const selfAnswer = await callTool({
      root: s.root,
      conversationId: implementationId,
      role: 'implementation',
      tool: 'handoff_clarification_respond',
      input: { clarificationId: clarification.id, answer: 'I answer myself.' },
    })
    assert.equal(selfAnswer.ok, false)
    assert.match(selfAnswer.error?.message ?? '', /implementation/i)
    const { manager: other } = await setupManager({ root: s.root })
    for (const tool of ['handoff_clarification_get', 'handoff_clarification_respond']) {
      const attempt = await callTool({
        root: s.root,
        conversationId: other.id,
        role: 'manager',
        tool,
        input:
          tool === 'handoff_clarification_get'
            ? { clarificationId: clarification.id }
            : { clarificationId: clarification.id, answer: 'Mine now.' },
      })
      assert.equal(attempt.ok, false, tool)
      assert.match(attempt.error?.message ?? '', /belongs to this Manager|not found|No /i)
    }
    const listed = await callTool({
      root: s.root,
      conversationId: other.id,
      role: 'manager',
      tool: 'handoff_clarification_list',
      input: {},
    })
    assert.equal(listed.ok, true)
    assert.equal(listed.result.clarifications.length, 0)
    const owner = await callTool({
      root: s.root,
      conversationId: s.manager.id,
      role: 'manager',
      tool: 'handoff_clarification_list',
      input: {},
    })
    assert.equal(owner.result.clarifications.length, 1)
    // A conversation with no running handoff cannot create a question.
    const task = await createAgentConversation({
      root: s.root,
      input: { typeId: 'task' },
    })
    const stray = await callTool({
      root: s.root,
      conversationId: task.id,
      role: 'implementation',
      tool: 'handoff_request_clarification',
      input: { question: 'Anything?' },
    })
    assert.equal(stray.ok, false)
    // Another project's clarification is not visible from this one.
    const elsewhere = await createTempRepository()
    try {
      await assert.rejects(
        getClarification({ root: elsewhere.root, clarificationId: clarification.id }),
        /No clarification/,
      )
    } finally {
      await elsewhere.cleanup()
    }
  } finally {
    await s.cleanup()
  }
})

test('collaboration limits: repeated questions get the earlier answer and the per-run limit raises attention', async () => {
  let asked = 0
  const chattyImplementation: ScriptedTurn = async ({ handoff, tool }) => {
    if (handoff.kind === 'report_request') return { reply: 'Stopping.' }
    asked += 1
    if (asked === 2) {
      const repeat = await tool({
        role: 'implementation',
        tool: 'handoff_request_clarification',
        input: { question: QUESTION },
      })
      assert.equal(repeat.ok, false)
      assert.match(repeat.error?.message ?? '', /already asked/)
    }
    const next = await tool({
      role: 'implementation',
      tool: 'handoff_request_clarification',
      input: { question: asked === 1 ? QUESTION : `Question number ${asked}` },
    })
    if (!next.ok) {
      assert.match(next.error?.message ?? '', /limit/)
      return { reply: 'Limit reached; stopping.' }
    }
    return { reply: 'Asked.' }
  }
  const repeatingManager: ScriptedTurn = async ({ handoff, tool }) => {
    if (handoff.kind !== 'clarification_request') return { reply: 'Noted.' }
    await tool({
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: {
        clarificationId: handoff.clarificationId,
        answer: 'Use events_project_time.',
      },
    })
    return { reply: 'Answered.' }
  }
  const s = await scenario({
    implementation: chattyImplementation,
    manager: repeatingManager,
  })
  try {
    await settle({ kick: s.coordinator.kick, cycles: 30 })
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.equal(view.clarifications.length, MAX_CLARIFICATIONS_PER_RUN)
    assert.equal(view.attention?.kind, 'intervention')
    assert.match(view.attention?.reason ?? '', /limit/)
    // Clarification never added attempts or revisions.
    assert.equal(view.runs.length, 1)
    assert.equal(view.revisions.length, 1)
  } finally {
    await s.cleanup()
  }
})

test('an archived Manager keeps the question and raises attention instead of redirecting it', async () => {
  const s = await scenario({ implementation: askingImplementation, manager: idleManager })
  try {
    // Hold the Manager busy so the question is not delivered before it is archived.
    s.runtime.busy.add(s.manager.id)
    await settle({ kick: s.coordinator.kick, cycles: 3 })
    const { updateAgentConversationInbox } =
      await import('../src/core/agents/agentConversations/agentConversations')
    await updateAgentConversationInbox({
      root: s.root,
      id: s.manager.id,
      action: 'archive',
    })
    s.runtime.busy.delete(s.manager.id)
    await settle({ kick: s.coordinator.kick, cycles: 3 })
    const view = await getHandoffView({ root: s.root, handoffId: s.handoffId })
    assert.equal(view.clarifications[0].status, 'awaiting_manager')
    assert.equal(view.attention?.kind, 'intervention')
    assert.match(
      view.attention?.reason ?? '',
      /Manager conversation that owns this question/,
    )
    assert.equal(markersTo(s.runtime.sent, 'clarification_request').length, 0)
  } finally {
    await s.cleanup()
  }
})

test('recovery: a question already in the Manager thread is not sent again after a crash', async () => {
  const s = await scenario({ implementation: askingImplementation, manager: idleManager })
  try {
    // The first send reaches the thread but the runtime throws, as if it crashed after delivery.
    const original = s.runtime.port.send
    let crashed = false
    s.runtime.port.send = async (args) => {
      if (args.handoff.kind === 'clarification_request' && !crashed) {
        crashed = true
        const { appendAgentConversationMessages } =
          await import('../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages')
        await appendAgentConversationMessages({
          root: s.root,
          id: args.conversationId,
          messages: [{ role: 'user', text: args.message, handoff: args.handoff }],
        })
        throw new Error('runtime exited after writing the message')
      }
      return original(args)
    }
    await settle({ kick: s.coordinator.kick, cycles: 5 })
    const thread = await getAgentConversation({ root: s.root, id: s.manager.id })
    const requests = thread.messages.filter(
      (message) =>
        (message.handoff as { kind?: string } | undefined)?.kind ===
        'clarification_request',
    )
    assert.equal(requests.length, 1)
    const delivery = (
      await getHandoff({ root: s.root, handoffId: s.handoffId })
    ).deliveries.find((item) => item.purpose === 'clarification_request')
    assert.equal(delivery?.status, 'delivered')
    assert.equal(delivery?.messageId, requests[0].id)
  } finally {
    await s.cleanup()
  }
})
