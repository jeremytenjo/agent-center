/**
 * A long-running, multi-Manager soak of the handoff coordinator on the
 * deterministic fake runtime (tests/helpers/fakeHandoffRuntime), against an
 * isolated database. Each round every Manager dispatches one handoff, cycling
 * through five behaviors: a plain report; a tool clarification followed by a
 * changes-requested review and a second revision; a provider permission the
 * person allows a few cycles later; a question the Manager escalates and the
 * person decides; and an attempt that never reports, fails, and is revised.
 * Between rounds it checks invariants and samples memory; at the end it
 * drains every handoff and prints a JSON summary. It exits non-zero when an
 * invariant failed.
 *
 *   node --import tsx --import ./tests/setupTestEnv.ts \
 *     scripts/soakHandoffs/soakHandoffs.ts [--minutes 20] [--managers 6]
 *
 * It measures this machine with fake agents: not real providers, and not the
 * desktop UI.
 */
import assert from 'node:assert/strict'

import { appendAgentConversationMessages } from '../../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { getDatabase } from '../../src/core/database/databaseConnection/databaseConnection'
import { decideClarification } from '../../src/modules/handoffs/core/handoffClarifications/answerClarification/answerClarification'
import { getHandoffOverview } from '../../src/modules/handoffs/core/handoffOverview/handoffOverview'
import { requestInitiativeAuthorization } from '../../src/modules/handoffs/core/initiatives/initiatives'
import { authorizeInitiative } from '../../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import { createHandoffCoordinator } from '../../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import {
  callTool,
  completedReport,
  configureTestCredentials,
  createFakeRuntime,
  revision,
  setupManager,
  type ScriptedTurn,
} from '../../tests/helpers/fakeHandoffRuntime'
import { createTempRepository } from '../../tests/helpers/fixtures'

const argument = (name: string, fallback: number): number => {
  const index = process.argv.indexOf(`--${name}`)
  const value = index > 0 ? Number(process.argv[index + 1]) : NaN
  return Number.isFinite(value) && value > 0 ? value : fallback
}
const minutes = argument('minutes', 20)
const managerCount = argument('managers', 6)
const HANDOFFS_PER_INITIATIVE = 12

type Scenario = 'report' | 'revise' | 'permission' | 'decision' | 'failure'
const scenarios: Scenario[] = ['report', 'revise', 'permission', 'decision', 'failure']

await configureTestCredentials()
const fixture = await createTempRepository()
const { root } = fixture
const scenarioOf = new Map<string, Scenario>()
const revisionOf = new Map<string, number>()
const escalated = new Set<string>()
/** Permission requests waiting for the person, with the round they were raised. */
const permissions = new Map<string, { round: number; handoffId: string }>()
const failures: string[] = []
const coordinatorErrors: string[] = []
let round = 0

const fail = (message: string): void => {
  failures.push(`round ${round}: ${message}`)
}

/** Every marker this soak acts on names its handoff; some union members type it loosely. */
const handoffIdOf = (handoff: { kind: string }): string =>
  String((handoff as { handoffId?: unknown }).handoffId ?? '')

const implementation: ScriptedTurn = async ({ conversationId, handoff, tool }) => {
  const handoffId = handoffIdOf(handoff)
  const scenario = scenarioOf.get(handoffId) ?? 'report'
  const attempt = revisionOf.get(handoffId) ?? 1
  const report = async () => {
    const submitted = await tool({
      role: 'implementation',
      tool: 'handoff_submit_report',
      input: { report: completedReport },
    })
    if (!submitted.ok) fail(`report refused: ${submitted.error?.message}`)
    return { reply: 'Reported.' }
  }
  if (handoff.kind === 'clarification_response') return report()
  if (handoff.kind !== 'instructions' && handoff.kind !== 'report_request')
    return { reply: 'Noted.' }
  if (scenario === 'failure' && attempt === 1) return { reply: 'I could not finish.' }
  if (handoff.kind === 'report_request') return report()
  if ((scenario === 'revise' && attempt === 1) || scenario === 'decision') {
    const asked = await tool({
      role: 'implementation',
      tool: 'handoff_request_clarification',
      input: { question: `Which approach for ${handoffId.slice(0, 8)}?` },
    })
    if (!asked.ok) fail(`clarification refused: ${asked.error?.message}`)
    return { reply: 'Asked the Manager.' }
  }
  if (scenario === 'permission') {
    // The turn stays live, blocked on a provider permission only the person answers.
    runtime.busy.add(conversationId)
    runtime.waiting.set(conversationId, { id: `approval-${handoffId}` })
    permissions.set(conversationId, { round, handoffId: handoffId })
    return { reply: null }
  }
  return report()
}

const manager: ScriptedTurn = async ({ handoff, tool }) => {
  const handoffId = handoffIdOf(handoff)
  const scenario = scenarioOf.get(handoffId) ?? 'report'
  const attempt = revisionOf.get(handoffId) ?? 1
  const revise = async () => {
    const revised = await tool({
      role: 'manager',
      tool: 'handoff_revise',
      input: { id: handoffId, expectedRevision: attempt, revision },
    })
    if (!revised.ok) return fail(`revise refused: ${revised.error?.message}`)
    revisionOf.set(handoffId, attempt + 1)
    const dispatched = await tool({
      role: 'manager',
      tool: 'handoff_dispatch',
      input: { id: handoffId },
    })
    if (!dispatched.ok) fail(`redispatch refused: ${dispatched.error?.message}`)
  }
  if (handoff.kind === 'clarification_request') {
    const clarificationId = String(
      (handoff as { clarificationId?: unknown }).clarificationId ?? '',
    )
    if (scenario === 'decision' && !escalated.has(clarificationId)) {
      escalated.add(clarificationId)
      const result = await tool({
        role: 'manager',
        tool: 'handoff_clarification_escalate',
        input: {
          clarificationId,
          reason: 'This changes data.',
          recommendation: 'Keep it.',
          alternatives: ['Drop it', 'Keep it'],
        },
      })
      if (!result.ok) fail(`escalate refused: ${result.error?.message}`)
      return { reply: 'Escalated.' }
    }
    const answered = await tool({
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: { clarificationId, answer: 'Use the indexed approach.' },
    })
    if (!answered.ok) fail(`answer refused: ${answered.error?.message}`)
    return { reply: 'Answered.' }
  }
  if (handoff.kind === 'failure') {
    await revise()
    return { reply: 'Revised after the failure.' }
  }
  if (handoff.kind === 'report') {
    if (scenario === 'revise' && attempt === 1) {
      const reviewed = await tool({
        role: 'manager',
        tool: 'handoff_review',
        input: {
          id: handoffId,
          decision: 'changes_requested',
          feedback: 'Run the tests.',
          requiredCorrections: ['Run npm run test.'],
        },
      })
      if (!reviewed.ok) fail(`review refused: ${reviewed.error?.message}`)
      await revise()
      return { reply: 'Requested changes.' }
    }
    const accepted = await tool({
      role: 'manager',
      tool: 'handoff_review',
      input: { id: handoffId, decision: 'accepted' },
    })
    if (!accepted.ok) fail(`accept refused: ${accepted.error?.message}`)
    return { reply: 'Accepted.' }
  }
  return { reply: 'Noted.' }
}

const runtime = createFakeRuntime({ root, turns: { implementation, manager } })
const coordinator = createHandoffCoordinator({
  root,
  runtime: runtime.port,
  intervalMs: 3_600_000,
  onError: (error) => coordinatorErrors.push(String(error).slice(0, 500)),
})

const managers = await Promise.all(
  Array.from(
    { length: managerCount },
    async () => (await setupManager({ root })).manager,
  ),
)
const initiativeOf = new Map<string, { id: string; handoffs: number }>()
const newInitiative = async (managerId: string) => {
  const created = await callTool({
    root,
    conversationId: managerId,
    role: 'manager',
    tool: 'initiative_create',
    input: {
      title: 'Soak',
      objective: 'Keep handoffs flowing.',
      scope: {
        scope: 'Soak the coordinator.',
        limits: {
          maxConcurrentRuns: 2,
          maxAttemptsPerHandoff: 4,
          maxRevisionCycles: 3,
          maxTotalAttempts: 200,
        },
      },
    },
  })
  assert.ok(created.ok, created.error?.message ?? 'initiative_create failed')
  const id = created.result.initiative.id as string
  await requestInitiativeAuthorization({
    root,
    initiativeId: id,
    expectedScopeVersion: 1,
  })
  await authorizeInitiative({
    root,
    initiativeId: id,
    trustedHost: true,
    input: { confirmHuman: true, authorizedBy: 'Soak', expectedScopeVersion: 1 },
  })
  initiativeOf.set(managerId, { id, handoffs: 0 })
}

let dispatched = 0
/** A Manager keeps at most this many unfinished handoffs, so the soak runs steady instead of piling up. */
const MAX_OPEN_PER_MANAGER = 6
const dispatchOne = async (managerId: string) => {
  const { database } = getDatabase({})
  const open = database
    .prepare(
      "SELECT COUNT(*) AS count FROM handoffs WHERE manager_conversation_id = ? AND status NOT IN ('accepted', 'cancelled')",
    )
    .get(managerId) as { count: number }
  if (Number(open.count) >= MAX_OPEN_PER_MANAGER) return
  let initiative = initiativeOf.get(managerId)
  if (!initiative || initiative.handoffs >= HANDOFFS_PER_INITIATIVE) {
    await newInitiative(managerId)
    initiative = initiativeOf.get(managerId)!
  }
  const scenario = scenarios[dispatched % scenarios.length]
  const created = await callTool({
    root,
    conversationId: managerId,
    role: 'manager',
    tool: 'handoff_create',
    input: { initiativeId: initiative.id, title: `Soak ${dispatched}`, revision },
  })
  if (!created.ok) return fail(`create refused: ${created.error?.message}`)
  const id = created.result.handoff.id as string
  scenarioOf.set(id, scenario)
  revisionOf.set(id, 1)
  const sent = await callTool({
    root,
    conversationId: managerId,
    role: 'manager',
    tool: 'handoff_dispatch',
    input: { id },
  })
  if (!sent.ok) return fail(`dispatch refused: ${sent.error?.message}`)
  initiative.handoffs += 1
  dispatched += 1
}

/** The person: allows permissions after two rounds and decides escalated questions. */
const actAsPerson = async () => {
  for (const [conversationId, permission] of permissions) {
    if (round - permission.round < 2) continue
    runtime.waiting.delete(conversationId)
    const submitted = await callTool({
      root,
      conversationId,
      role: 'implementation',
      tool: 'handoff_submit_report',
      input: { report: completedReport },
    })
    if (!submitted.ok)
      fail(`report after permission refused: ${submitted.error?.message}`)
    await appendAgentConversationMessages({
      root,
      id: conversationId,
      messages: [{ role: 'agent', text: 'Done after the permission.' }],
    })
    runtime.busy.delete(conversationId)
    permissions.delete(conversationId)
  }
  const { database } = getDatabase({})
  const waiting = database
    .prepare("SELECT id FROM handoff_clarifications WHERE status = 'awaiting_user'")
    .all() as { id: string }[]
  for (const { id } of waiting)
    await decideClarification({
      root,
      clarificationId: id,
      trustedHost: true,
      input: { confirmHuman: true, decidedBy: 'Soak', choice: 'Keep it' },
    })
}

/** Attention counted by SQL (summary) and by the JavaScript rules (items) agree. */
const checkAttention = async () => {
  const first = await getHandoffOverview({ root, query: { limit: 50 } })
  let fromItems = 0
  let cursor: string | null = null
  let page = first
  for (;;) {
    for (const item of page.initiatives) {
      if (
        ['awaiting_authorization', 'awaiting_decision'].includes(item.initiative.status)
      )
        fromItems += 1
      for (const entry of item.handoffs) fromItems += entry.attentions.length
    }
    cursor = page.nextCursor
    if (!cursor) break
    page = await getHandoffOverview({ root, query: { limit: 50, cursor } })
  }
  if (first.summary.attention !== fromItems)
    fail(`attention summary ${first.summary.attention} != items ${fromItems}`)
  return { attention: first.summary.attention }
}

const checkStore = () => {
  const { database } = getDatabase({})
  const quick = String(
    (database.prepare('PRAGMA quick_check').get() as Record<string, unknown>).quick_check,
  )
  if (quick !== 'ok') fail(`quick_check: ${quick}`)
  const keys = database.prepare('PRAGMA foreign_key_check').all()
  if (keys.length) fail(`foreign keys: ${JSON.stringify(keys.slice(0, 3))}`)
  const stuck = database
    .prepare('SELECT COUNT(*) AS count FROM handoff_deliveries WHERE attempt_count > 5')
    .get() as { count: number }
  if (Number(stuck.count) > 0) fail(`${stuck.count} deliveries retried more than 5 times`)
}

const kick = async (cycles: number) => {
  for (let index = 0; index < cycles; index += 1) await coordinator.kick()
}

const startedAt = Date.now()
const deadline = startedAt + minutes * 60_000
const samples: {
  round: number
  seconds: number
  rssMiB: number
  heapMiB: number
  attention: number
}[] = []
const rounds: number[] = []
while (Date.now() < deadline) {
  round += 1
  const roundStart = Date.now()
  for (const { id } of managers) await dispatchOne(id)
  await kick(6)
  await actAsPerson()
  await kick(4)
  rounds.push(Date.now() - roundStart)
  if (round % 10 === 0) {
    checkStore()
    const { attention } = await checkAttention()
    const memory = process.memoryUsage()
    samples.push({
      round,
      seconds: Math.round((Date.now() - startedAt) / 1000),
      rssMiB: Math.round(memory.rss / 1048576),
      heapMiB: Math.round(memory.heapUsed / 1048576),
      attention,
    })
  }
}

// Drain: let every handoff finish, with the person still answering.
let drainCycles = 0
const unfinished = () => {
  const { database } = getDatabase({})
  return Number(
    (
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM handoffs WHERE status NOT IN ('accepted', 'cancelled')",
        )
        .get() as { count: number }
    ).count,
  )
}
while (unfinished() > 0 && drainCycles < 400) {
  round += 1
  drainCycles += 1
  await actAsPerson()
  await kick(5)
}
checkStore()
const { attention } = await checkAttention()
coordinator.close()

const { database } = getDatabase({})
const counted = (sql: string) =>
  Number((database.prepare(sql).get() as { count: number }).count)
const statuses = Object.fromEntries(
  (
    database
      .prepare('SELECT status, COUNT(*) AS count FROM handoffs GROUP BY status')
      .all() as { status: string; count: number }[]
  ).map((row) => [row.status, Number(row.count)]),
)
const activeRuns = counted(
  "SELECT COUNT(*) AS count FROM handoff_runs WHERE status IN ('reserved', 'running')",
)
if (unfinished() > 0) fail(`${unfinished()} handoffs did not finish while draining`)
if (activeRuns > 0) fail(`${activeRuns} runs were still active after draining`)
if (attention !== 0) fail(`attention ${attention} after draining`)
if (coordinatorErrors.length) fail(`${coordinatorErrors.length} coordinator errors`)

// Every report reached its own Manager, and only that Manager.
const managerOfHandoff = new Map(
  (
    database
      .prepare(
        'SELECT h.id AS handoff, h.manager_conversation_id AS manager FROM handoffs AS h',
      )
      .all() as { handoff: string; manager: string }[]
  ).map((row) => [row.handoff, row.manager]),
)
const misrouted = runtime.sent.filter(
  (entry) =>
    ['report', 'failure', 'clarification_request'].includes(entry.handoff.kind) &&
    managerOfHandoff.get(handoffIdOf(entry.handoff)) !== entry.conversationId,
).length
if (misrouted) fail(`${misrouted} Manager turns reached the wrong Manager`)

const sorted = [...rounds].sort((a, b) => a - b)
const summary = {
  machine: { node: process.version, platform: process.platform, arch: process.arch },
  minutes,
  managers: managerCount,
  rounds: rounds.length,
  drainCycles,
  handoffs: dispatched,
  statuses,
  runs: counted('SELECT COUNT(*) AS count FROM handoff_runs'),
  events: counted('SELECT COUNT(*) AS count FROM handoff_events'),
  clarifications: counted('SELECT COUNT(*) AS count FROM handoff_clarifications'),
  reviews: counted('SELECT COUNT(*) AS count FROM handoff_reviews'),
  deliveries: counted('SELECT COUNT(*) AS count FROM handoff_deliveries'),
  turnsDelivered: runtime.sent.length,
  roundMs: {
    median: sorted[Math.floor(sorted.length / 2)] ?? 0,
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    max: sorted.at(-1) ?? 0,
  },
  memory: {
    first: samples[0] ?? null,
    last: samples.at(-1) ?? null,
    samples: samples.length,
  },
  coordinatorErrors: coordinatorErrors.slice(0, 5),
  failures: failures.slice(0, 20),
  failureCount: failures.length,
}
console.log(JSON.stringify(summary, null, 2))
await fixture.cleanup()
process.exit(failures.length ? 1 : 0)
