import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import {
  groupAgentConversationSummaries,
  summarizeAgentConversation,
} from '../src/core/agents/agentConversations/agentConversationGroups/agentConversationGroups'
import { readAgentTypes } from '../src/core/agents/agentTypes/agentTypes'
import { backupDatabase } from '../src/core/database/backupDatabase/backupDatabase'
import {
  closeAllDatabases,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { readMigrationStatus } from '../src/core/database/migrateDatabase/migrateDatabase'
import { databaseSchemas } from '../src/core/database/databaseSchemas/databaseSchemas'
import { getHandoff } from '../src/modules/handoffs/core/handoffs/handoffs'
import { getInitiative } from '../src/modules/handoffs/core/initiatives/initiatives'
import {
  reserveHandoffRun,
  startHandoffRun,
} from '../src/modules/handoffs/core/handoffRuns/handoffRuns'
import {
  settleRemovedConversation,
  suspendManagerInitiatives,
} from '../src/modules/handoffs/core/conversationRemoval/conversationRemoval'
import { handoffsDatabaseSchema } from '../src/modules/handoffs/core/databaseSchemas'
import {
  MANAGER_AGENT_TYPE_ID,
  type AgentConversation,
} from '../src/schemas/agentType.schema'
import {
  authorizedInitiativeViaTools,
  callTool,
  configureTestCredentials,
  setupManager,
} from './helpers/fakeHandoffRuntime'
import { createTempRepository } from './helpers/fixtures'

const revision = { objective: 'Index events.', instructions: 'Add the index.' }

async function readyHandoffWithDestination(props: {
  root: string
  managerId: string
  initiativeId: string
  destination: string
}) {
  const created = await callTool({
    root: props.root,
    conversationId: props.managerId,
    role: 'manager',
    tool: 'handoff_create',
    input: { initiativeId: props.initiativeId, title: 'Index events', revision },
  })
  assert.ok(created.ok, created.error?.message ?? '')
  const { assignHandoffDestination } =
    await import('../src/modules/handoffs/core/handoffs/handoffs')
  await assignHandoffDestination({
    root: props.root,
    handoffId: created.result.handoff.id,
    input: { conversationId: props.destination, expectedConversationId: null },
  })
  return { handoffId: created.result.handoff.id as string }
}

test('legacy custom "manager" conversations never group under the built-in Manager', async () => {
  const fixture = await createTempRepository()
  try {
    const builtIn = await createAgentConversation({
      root: fixture.root,
      input: { typeId: MANAGER_AGENT_TYPE_ID },
    })
    const legacy: AgentConversation = {
      ...builtIn,
      id: '00000000-0000-4000-8000-00000000000a',
      typeName: 'My old manager',
      typeBuiltIn: undefined,
    }
    const { types } = await readAgentTypes({ root: fixture.root })
    const summaries = [builtIn, legacy].map((conversation) =>
      summarizeAgentConversation({ conversation }),
    )
    const groups = groupAgentConversationSummaries({ types, summaries })
    const managerGroup = groups.find((group) => group.typeId === MANAGER_AGENT_TYPE_ID)
    assert.deepEqual(
      managerGroup?.conversations.map((conversation) => conversation.id),
      [builtIn.id],
    )
    const legacyGroup = groups.find((group) =>
      group.conversations.some((conversation) => conversation.id === legacy.id),
    )
    assert.ok(legacyGroup)
    assert.notEqual(legacyGroup.typeId, MANAGER_AGENT_TYPE_ID)
    assert.equal(legacyGroup.typeName, 'My old manager')
    // Presentation only: the stored snapshot is untouched and gains nothing.
    assert.equal(legacy.typeId, MANAGER_AGENT_TYPE_ID)
    assert.equal(summaries[1].typeBuiltIn, undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('deleting or archiving conversations settles handoff work without losing history', async () => {
  await configureTestCredentials()
  const fixture = await createTempRepository()
  try {
    const { root } = fixture
    const { manager } = await setupManager({ root })
    const reservedTask = await createAgentConversation({
      root,
      input: { typeId: 'task' },
    })
    const runningTask = await createAgentConversation({ root, input: { typeId: 'task' } })
    const { initiativeId } = await authorizedInitiativeViaTools({
      root,
      managerId: manager.id,
      limits: {
        maxConcurrentRuns: 2,
        maxAttemptsPerHandoff: 3,
        maxRevisionCycles: 3,
        maxTotalAttempts: 20,
      },
    })
    const reserved = await readyHandoffWithDestination({
      root,
      managerId: manager.id,
      initiativeId,
      destination: reservedTask.id,
    })
    const running = await readyHandoffWithDestination({
      root,
      managerId: manager.id,
      initiativeId,
      destination: runningTask.id,
    })
    await reserveHandoffRun({ root, handoffId: reserved.handoffId })
    const { run } = await reserveHandoffRun({ root, handoffId: running.handoffId })
    await startHandoffRun({ root, runId: run.id, references: {} })

    // A reserved run gives its place back; its handoff waits for a new destination.
    await settleRemovedConversation({
      root,
      conversationId: reservedTask.id,
      reason: 'The implementation conversation was deleted.',
    })
    const afterReserved = await getHandoff({ root, handoffId: reserved.handoffId })
    assert.equal(afterReserved.runs[0].status, 'cancelled')
    assert.equal(afterReserved.handoff.destinationConversationId, null)

    // A running run is interrupted and its handoff fails, keeping the run as history.
    await settleRemovedConversation({
      root,
      conversationId: runningTask.id,
      reason: 'The implementation conversation was deleted.',
    })
    const afterRunning = await getHandoff({ root, handoffId: running.handoffId })
    assert.equal(afterRunning.runs[0].status, 'interrupted')
    assert.equal(afterRunning.handoff.status, 'failed')

    // A retired Manager's executable initiatives pause; nothing is deleted.
    await suspendManagerInitiatives({
      root,
      managerConversationId: manager.id,
      reason: 'The Manager conversation was archived.',
    })
    const { initiative } = await getInitiative({ root, initiativeId })
    assert.equal(initiative.status, 'paused')
  } finally {
    await fixture.cleanup()
  }
})

test('a populated Phase 1 database upgrades through latest migrations after a backup and keeps its records', async () => {
  await configureTestCredentials()
  const later = handoffsDatabaseSchema.migrations.slice(1)
  assert.ok(later.length >= 2)
  assert.equal(later.at(-1)!.version, 6)
  const fixture = await createTempRepository()
  const backups = mkdtempSync(path.join(tmpdir(), 'agent-center-handoff-backup-'))
  // A fresh database file, held at v1 as Phase 1 shipped it, then filled.
  const previousPath = process.env.AGENT_CENTER_DATABASE_PATH
  closeAllDatabases()
  process.env.AGENT_CENTER_DATABASE_PATH = path.join(backups, 'agent-center.sqlite')
  ;(handoffsDatabaseSchema.migrations as unknown[]).splice(1)
  let initiativeId = ''
  let handoffId = ''
  try {
    closeAllDatabases()
    const { root } = fixture
    const { manager } = await setupManager({ root })
    const task = await createAgentConversation({ root, input: { typeId: 'task' } })
    ;({ initiativeId } = await authorizedInitiativeViaTools({
      root,
      managerId: manager.id,
    }))
    ;({ handoffId } = await readyHandoffWithDestination({
      root,
      managerId: manager.id,
      initiativeId,
      destination: task.id,
    }))
    const { database } = getDatabase({})
    assert.equal(
      database
        .prepare("SELECT name FROM sqlite_master WHERE name = 'handoff_reports'")
        .get(),
      undefined,
    )
    await backupDatabase({
      database,
      destination: path.join(backups, 'before-v2.sqlite'),
    })
    closeAllDatabases()
  } finally {
    ;(handoffsDatabaseSchema.migrations as unknown[]).push(...later)
  }

  try {
    // Reopening with the real registry applies v2 to the populated database.
    const { database } = getDatabase({})
    const status = readMigrationStatus({ database, schemas: databaseSchemas })
    assert.ok(
      status.migrations
        .filter((migration) => migration.owner === 'handoffs')
        .every((migration) => migration.state === 'current'),
    )
    for (const table of ['handoff_clarifications', 'handoff_reviews'])
      assert.ok(
        database.prepare('SELECT name FROM sqlite_master WHERE name = ?').get(table),
        `${table} exists after the upgrade`,
      )
    const before = await getHandoff({ root: fixture.root, handoffId })
    assert.equal(before.handoff.status, 'ready')
    assert.equal(before.handoff.attentionReason, null)
    assert.equal(before.revisions.length, 1)

    // The upgraded records work with the new behavior.
    const { run } = await reserveHandoffRun({ root: fixture.root, handoffId })
    await startHandoffRun({ root: fixture.root, runId: run.id, references: {} })
    const details = await getHandoff({ root: fixture.root, handoffId })
    assert.equal(details.runs[0].status, 'running')
    assert.equal(details.runs[0].reportRequestedAt, null)
    assert.equal(
      (await getInitiative({ root: fixture.root, initiativeId })).initiative.status,
      'active',
    )

    // The backup still holds the Phase 1 layout and data.
    const copy = new DatabaseSync(path.join(backups, 'before-v2.sqlite'), {
      readOnly: true,
    })
    try {
      assert.equal(
        (copy.prepare('SELECT COUNT(*) AS n FROM handoffs').get() as { n: number }).n,
        1,
      )
      assert.equal(
        copy
          .prepare("SELECT name FROM sqlite_master WHERE name = 'handoff_reports'")
          .get(),
        undefined,
      )
    } finally {
      copy.close()
    }
  } finally {
    closeAllDatabases()
    process.env.AGENT_CENTER_DATABASE_PATH = previousPath
    rmSync(backups, { recursive: true, force: true })
    await fixture.cleanup()
  }
})
