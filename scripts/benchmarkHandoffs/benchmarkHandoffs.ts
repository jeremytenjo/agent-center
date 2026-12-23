/**
 * Handoffs read-model benchmark on a synthetic history.
 *
 * Run it in an isolated profile (it refuses the installation database):
 *   node --import tsx --import ./tests/setupTestEnv.ts scripts/benchmarkHandoffs/benchmarkHandoffs.ts [clones]
 *
 * It drives one complete initiative through the real core, tools and
 * coordinator against the deterministic test runtime (a Manager-routed
 * clarification, a structured review that requests changes, a revision, and
 * an accepted report), then clones every handoff record of it `clones` times
 * with fresh ids across eight Managers, so the clones look like real rows.
 * It reports timings for the reads the Handoffs panel and the coordinator
 * make, and SQLite's query plan for the hot lookups.
 */
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { performance } from 'node:perf_hooks'

import { getDatabase } from '../../src/core/database/databaseConnection/databaseConnection'
import { getHandoffOverview } from '../../src/modules/handoffs/core/handoffOverview/handoffOverview'
import { getHandoffView } from '../../src/modules/handoffs/core/handoffViews/handoffViews'
import { listInitiativeHistory } from '../../src/modules/handoffs/core/initiatives/initiatives'
import { openHandoffStore } from '../../src/modules/handoffs/core/handoffWork/handoffWork'
import {
  handoffAttentionCountSql,
  handoffAttentionSql,
} from '../../src/modules/handoffs/core/handoffAttention/handoffAttention'
import { createHandoffCoordinator } from '../../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import {
  authorizedInitiativeViaTools,
  completedReport,
  configureTestCredentials,
  createAndDispatch,
  createFakeRuntime,
  settle,
  setupManager,
  type ScriptedTurn,
} from '../../tests/helpers/fakeHandoffRuntime'
import { createTempRepository } from '../../tests/helpers/fixtures'

const clones = Number(process.argv[2] ?? 400)
const managers = 8

const tables = [
  'initiatives',
  'initiative_scope_versions',
  'initiative_authorizations',
  'handoffs',
  'handoff_revisions',
  'handoff_assignments',
  'handoff_runs',
  'handoff_deliveries',
  'handoff_reports',
  'handoff_run_snapshots',
  'handoff_clarifications',
  'handoff_reviews',
  'handoff_events',
]

let reviews = 0
const implementation: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind === 'instructions' && handoff.revision === 1) {
    await tool({
      role: 'implementation',
      tool: 'handoff_request_clarification',
      input: { question: 'Which index name should I use?' },
    })
    return { reply: 'Asked.' }
  }
  if (['clarification_response', 'instructions'].includes(handoff.kind)) {
    await tool({
      role: 'implementation',
      tool: 'handoff_submit_report',
      input: { report: completedReport },
    })
    return { reply: 'Reported. '.repeat(400) }
  }
  return { reply: 'Nothing to do.' }
}
const manager: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind === 'clarification_request') {
    await tool({
      role: 'manager',
      tool: 'handoff_clarification_respond',
      input: { clarificationId: handoff.clarificationId, answer: 'Use events_by_time.' },
    })
    return { reply: 'Answered.' }
  }
  if (handoff.kind === 'report') {
    reviews += 1
    const reviewed = await tool({
      role: 'manager',
      tool: 'handoff_review',
      input: {
        id: handoff.handoffId,
        decision: reviews === 1 ? 'changes_requested' : 'accepted',
        ...(reviews === 1 ? { feedback: 'Add the missing test.' } : {}),
        criteria: [
          {
            criterion: 'Index exists',
            status: reviews === 1 ? 'not_met' : 'met',
            evidence: 'migration file',
            source: 'agent_reported',
          },
        ],
      },
    })
    if (!reviewed.ok) console.error('review failed', reviewed.error?.message)
    return { reply: 'Reviewed.' }
  }
  return { reply: 'Noted.' }
}

function time<T>(label: string, runs: number, action: () => Promise<T> | T) {
  return async () => {
    await action()
    const samples: number[] = []
    for (let index = 0; index < runs; index += 1) {
      const started = performance.now()
      await action()
      samples.push(performance.now() - started)
    }
    samples.sort((a, b) => a - b)
    const median = samples[Math.floor(samples.length / 2)]
    const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))]
    console.log(
      `${label.padEnd(58)} median ${median.toFixed(2)} ms  p95 ${p95.toFixed(2)} ms`,
    )
  }
}

await configureTestCredentials()
const fixture = await createTempRepository()
const { root } = fixture
const { manager: managerConversation } = await setupManager({ root })
const { initiativeId } = await authorizedInitiativeViaTools({
  root,
  managerId: managerConversation.id,
})
const { handoffId } = await createAndDispatch({
  root,
  managerId: managerConversation.id,
  initiativeId,
})
const runtime = createFakeRuntime({ root, turns: { implementation, manager } })
const coordinator = createHandoffCoordinator({
  root,
  runtime: runtime.port,
  intervalMs: 60_000,
})
await settle({ kick: coordinator.kick, cycles: 14 })
coordinator.close()

const { store } = await openHandoffStore({ root })
const { database } = store
const seed = (await getHandoffView({ root, handoffId })).handoff
console.log(`Seed handoff status: ${seed.status}, revision ${seed.currentRevision}`)

// Clone every record of the seed initiative with fresh ids.
const idColumns = (table: string) =>
  (database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
    .map((column) => column.name)
    .filter((name) => name !== 'sequence')
const started = performance.now()
database.exec('PRAGMA foreign_keys = OFF')
database.exec('BEGIN IMMEDIATE')
Array.from({ length: clones }, (_, index) => index + 1).forEach((clone) => {
  const managerSuffix = `-m${clone % managers}`
  tables.forEach((table) => {
    const columns = idColumns(table)
    const select = columns.map((name) => {
      if (name === 'project_id') return name
      if (/(^|_)conversation_id$/.test(name) && name.includes('manager'))
        return `CASE WHEN ${name} IS NULL THEN NULL ELSE ${name} || '${managerSuffix}' END`
      if (name === 'id' || name.endsWith('_id') || name === 'idempotency_key')
        return `CASE WHEN ${name} IS NULL THEN NULL ELSE ${name} || '-c${clone}' END`
      return name
    })
    // Rows belong to the initiative directly, through a handoff, or through a run.
    const owned =
      table === 'initiatives'
        ? `id = '${initiativeId}'`
        : columns.includes('initiative_id')
          ? `initiative_id = '${initiativeId}'`
          : columns.includes('handoff_id')
            ? `handoff_id IN (SELECT id FROM handoffs WHERE initiative_id = '${initiativeId}')`
            : `run_id IN (SELECT id FROM handoff_runs WHERE initiative_id = '${initiativeId}')`
    database.exec(
      `INSERT INTO ${table} (${columns.join(', ')}) SELECT ${select.join(', ')} FROM ${table} WHERE ${owned}`,
    )
  })
})
database.exec('COMMIT')
const violations = database.prepare('PRAGMA foreign_key_check').all()
database.exec('PRAGMA foreign_keys = ON')
assert.deepEqual(violations, [], 'cloned rows keep every reference')
const cloneMs = performance.now() - started

const counts = Object.fromEntries(
  tables.map((table) => [
    table,
    (
      database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
        count: number
      }
    ).count,
  ]),
)
console.log(`\nDataset: ${clones + 1} initiatives across ${managers + 1} Managers`)
console.log(counts)
console.log(`Cloned in ${cloneMs.toFixed(0)} ms`)

const lastManager = `${managerConversation.id}-m3`
await time('overview, project scope, first page', 30, () =>
  getHandoffOverview({ root, query: {} }),
)()
await time('overview, attention filter', 30, () =>
  getHandoffOverview({ root, query: { filter: 'attention' } }),
)()
await time('overview, one Manager scope', 30, () =>
  getHandoffOverview({ root, query: { conversationId: lastManager } }),
)()
await time('handoff view (revisions, runs, clarifications, reviews)', 30, () =>
  getHandoffView({ root, handoffId: `${handoffId}-c${clones}` }),
)()
await time('initiative history, first 100 events', 30, () =>
  listInitiativeHistory({ root, initiativeId: `${initiativeId}-c${clones}` }),
)()
await time('attention count over every handoff (SQL)', 30, () =>
  database
    .prepare(
      `SELECT SUM(${handoffAttentionCountSql}) FROM handoffs AS h JOIN initiatives AS i ON i.id = h.initiative_id WHERE h.project_id = ?`,
    )
    .get(store.projectId),
)()

const plans: [string, string, unknown[]][] = [
  [
    'open clarification by run',
    "SELECT * FROM handoff_clarifications WHERE run_id = ? AND status IN ('awaiting_manager', 'awaiting_user', 'answered')",
    ['x'],
  ],
  [
    'clarifications waiting on a Manager (workspace exemption)',
    `SELECT c.implementation_conversation_id FROM handoff_clarifications AS c JOIN handoff_runs AS r ON r.id = c.run_id AND r.status = 'running' WHERE c.project_id = ? AND c.manager_conversation_id = ? AND c.status IN ('awaiting_manager', 'awaiting_user')`,
    [store.projectId, lastManager],
  ],
  [
    'open clarifications for the coordinator',
    "SELECT * FROM handoff_clarifications WHERE project_id = ? AND status IN ('awaiting_manager', 'awaiting_user', 'answered')",
    [store.projectId],
  ],
  [
    'clarification history by handoff',
    'SELECT * FROM handoff_clarifications WHERE handoff_id = ? ORDER BY created_at',
    ['x'],
  ],
  ['review by run', 'SELECT * FROM handoff_reviews WHERE run_id = ?', ['x']],
  [
    'pending deliveries',
    "SELECT * FROM handoff_deliveries WHERE project_id = ? AND status IN ('pending', 'failed')",
    [store.projectId],
  ],
  [
    'overview page, attention filter',
    `SELECT i.id FROM initiatives AS i WHERE i.project_id = ? AND EXISTS (SELECT 1 FROM handoffs AS h WHERE h.initiative_id = i.id AND h.project_id = i.project_id AND ${handoffAttentionSql}) ORDER BY i.created_at DESC LIMIT 21`,
    [store.projectId],
  ],
  [
    'overview page, one Manager scope',
    `SELECT i.id FROM initiatives AS i WHERE i.project_id = ? AND (i.manager_conversation_id = ? OR EXISTS (SELECT 1 FROM handoffs AS h2 JOIN handoff_assignments AS a2 ON a2.handoff_id = h2.id WHERE h2.project_id = i.project_id AND h2.initiative_id = i.id AND a2.project_id = i.project_id AND a2.conversation_id = ?)) ORDER BY i.created_at DESC LIMIT 21`,
    [store.projectId, lastManager, lastManager],
  ],
  [
    'attention filter (SQL)',
    `SELECT h.id FROM handoffs AS h JOIN initiatives AS i ON i.id = h.initiative_id WHERE h.project_id = ? AND ${handoffAttentionSql}`,
    [store.projectId],
  ],
]
console.log('\nQuery plans')
plans.forEach(([label, sql, params]) => {
  const rows = database
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...(params as string[])) as {
    detail: string
  }[]
  console.log(`- ${label}`)
  rows.forEach((row) => console.log(`    ${row.detail}`))
})

const databasePath = getDatabase({}).database.location()
if (databasePath)
  console.log(
    `\nDatabase size: ${(statSync(databasePath).size / 1024 / 1024).toFixed(1)} MiB`,
  )
await fixture.cleanup()
