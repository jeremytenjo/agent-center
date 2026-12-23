import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import {
  closeAllDatabases,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { databaseSchemas } from '../src/core/database/databaseSchemas/databaseSchemas'
import { readMigrationStatus } from '../src/core/database/migrateDatabase/migrateDatabase'
import { getHandoffView } from '../src/modules/handoffs/core/handoffViews/handoffViews'
import { handoffsDatabaseSchema } from '../src/modules/handoffs/core/databaseSchemas'
import { createHandoffCoordinator } from '../src/modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import {
  authorizedInitiativeViaTools,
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
 * Phase 6 adds handoffs v6 as a forward-only migration. A database that
 * Phase 5 populated (v5: clarifications and structured reviews) must upgrade
 * after a backup and keep every historical record exactly.
 */

const implementation: ScriptedTurn = async ({ handoff, tool }) => {
  if (handoff.kind === 'instructions') {
    await tool({
      role: 'implementation',
      tool: 'handoff_request_clarification',
      input: { question: 'Which index name should I use?' },
    })
    return { reply: 'Asked.' }
  }
  if (handoff.kind === 'clarification_response') {
    await tool({
      role: 'implementation',
      tool: 'handoff_submit_report',
      input: { report: completedReport },
    })
    return { reply: 'Reported.' }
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
    const reviewed = await tool({
      role: 'manager',
      tool: 'handoff_review',
      input: {
        id: handoff.handoffId,
        decision: 'accepted',
        criteria: [
          {
            criterion: 'Index exists',
            status: 'met',
            evidence: 'migration file',
            source: 'agent_reported',
          },
        ],
      },
    })
    assert.ok(reviewed.ok, reviewed.error?.message ?? '')
    return { reply: 'Accepted.' }
  }
  return { reply: 'Noted.' }
}

test('a populated Phase 5 database upgrades to v6 after a backup and keeps its clarifications and reviews', async () => {
  await configureTestCredentials()
  const v6 = handoffsDatabaseSchema.migrations.slice(5)
  assert.deepEqual(
    v6.map((migration) => migration.version),
    [6],
  )
  const directory = mkdtempSync(path.join(tmpdir(), 'agent-center-handoff-v6-'))
  const previousPath = process.env.AGENT_CENTER_DATABASE_PATH
  const databasePath = path.join(directory, 'agent-center.sqlite')
  const fixture = await createTempRepository()
  closeAllDatabases()
  process.env.AGENT_CENTER_DATABASE_PATH = databasePath
  ;(handoffsDatabaseSchema.migrations as unknown[]).splice(5)
  let handoffId = ''
  try {
    const { root } = fixture
    const { manager: managerConversation } = await setupManager({ root })
    const { initiativeId } = await authorizedInitiativeViaTools({
      root,
      managerId: managerConversation.id,
    })
    ;({ handoffId } = await createAndDispatch({
      root,
      managerId: managerConversation.id,
      initiativeId,
    }))
    const runtime = createFakeRuntime({ root, turns: { implementation, manager } })
    const coordinator = createHandoffCoordinator({
      root,
      runtime: runtime.port,
      intervalMs: 60_000,
    })
    await settle({ kick: coordinator.kick, cycles: 10 })
    coordinator.close()
    const { database } = getDatabase({})
    const columns = (
      database.prepare('PRAGMA table_info(handoff_runs)').all() as { name: string }[]
    ).map((column) => column.name)
    assert.equal(columns.includes('permission_requested_at'), false, 'held at v5')
    closeAllDatabases()
  } finally {
    ;(handoffsDatabaseSchema.migrations as unknown[]).push(...v6)
  }

  const snapshot = (table: string) =>
    new DatabaseSync(databasePath, { readOnly: true })
      .prepare(`SELECT * FROM ${table} ORDER BY id`)
      .all()
      .map((row) => ({ ...row }))
  const before = {
    clarifications: snapshot('handoff_clarifications'),
    reviews: snapshot('handoff_reviews'),
    runs: snapshot('handoff_runs'),
  }
  assert.equal(before.clarifications.length, 1)
  assert.equal(before.reviews.length, 1)

  try {
    const { database } = getDatabase({})
    const status = readMigrationStatus({ database, schemas: databaseSchemas })
    const handoffs = status.migrations.find((entry) => entry.owner === 'handoffs')
    assert.equal(handoffs?.appliedVersion, 6)
    assert.equal(handoffs?.state, 'current')
    // A backup of the v5 database was taken before v6 ran.
    const backups = readdirSync(path.join(directory, 'backups'))
    assert.equal(backups.filter((name) => name.startsWith('pre-migration-')).length, 1)
    // History is unchanged, and the new column starts empty.
    assert.deepEqual(snapshot('handoff_clarifications'), before.clarifications)
    assert.deepEqual(snapshot('handoff_reviews'), before.reviews)
    const runs = snapshot('handoff_runs')
    const withoutNewColumn = runs.map((run) => {
      const copy: Record<string, unknown> = { ...run }
      delete copy.permission_requested_at
      return copy
    })
    assert.deepEqual(withoutNewColumn, before.runs)
    assert.ok(runs.every((run) => run.permission_requested_at === null))
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
    const view = await getHandoffView({ root: fixture.root, handoffId })
    assert.equal(view.handoff.status, 'accepted')
    assert.equal(view.clarifications[0].status, 'resolved')
    assert.equal(view.reviews[0].decision, 'accepted')
    assert.deepEqual(view.attentions, [])
  } finally {
    closeAllDatabases()
    if (previousPath) process.env.AGENT_CENTER_DATABASE_PATH = previousPath
    else delete process.env.AGENT_CENTER_DATABASE_PATH
    await fixture.cleanup()
    rmSync(directory, { recursive: true, force: true })
  }
})
