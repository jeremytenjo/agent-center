import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { flushActivityQueue } from '../src/core/activity/activityQueue/activityQueue'
import { reconcileActivity } from '../src/core/activity/reconcileActivity/reconcileActivity'
import {
  ingestActivity,
  listActivityEvents,
  pruneRedundantActivity,
  readActivityCheckpoint,
  readDevelopmentSession,
} from '../src/core/activity/activityStorage/activityStorage'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { closeDatabase } from '../src/core/database/databaseConnection/databaseConnection'
import { claimTask } from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'
import { agentConversationSchema } from '../src/schemas/agentType.schema'
import type { ActivityEventInput } from '../src/schemas/activity.schema'
import { createTempRepository } from './helpers/fixtures'

const at = '2026-04-02T12:00:00.000Z'

async function projectFixture() {
  const root = await mkdtemp(join(tmpdir(), 'development-activity-'))
  const { project } = await resolveActivityProject({ root })
  return { root, project, cleanup: () => rm(root, { recursive: true, force: true }) }
}

test('ingestion deduplicates per project, upgrades historical provenance, and pages by timestamp and id', async () => {
  const [first, second] = await Promise.all([projectFixture(), projectFixture()])
  try {
    const event: ActivityEventInput = {
      version: 1,
      source: 'external-adapter',
      sourceId: 'receipt-1',
      type: 'user_message',
      occurredAt: '2026-04-02T08:00:00-04:00',
      agentId: 'agent-1',
      featureId: 'same-feature',
    }
    const { project } = first
    const session = {
      id: 'session-1',
      startedAt: at,
      provider: 'example-provider',
      harness: 'example-harness',
      client: 'example-client',
    }
    const progress = {
      processor: 'adapter-v1',
      sourceKey: 'receipt-stream',
      cursor: 'receipt-1',
    }
    assert.equal(
      ingestActivity({
        project,
        origin: 'historical',
        events: [event],
        checkpoint: progress,
      }).inserted,
      1,
    )
    assert.equal(
      ingestActivity({ project, origin: 'historical', events: [event] }).inserted,
      0,
    )
    ingestActivity({
      project,
      origin: 'live',
      sessions: [session],
      events: [{ ...event, sessionId: session.id }],
    })
    ingestActivity({ project, origin: 'historical', events: [event] })
    const firstEvent = listActivityEvents({
      project,
      sessionId: session.id,
      agentId: 'agent-1',
      featureId: 'same-feature',
      type: 'user_message',
      since: at,
    }).events[0]!
    assert.equal(firstEvent.origin, 'live')
    assert.equal(firstEvent.occurredAt, event.occurredAt)
    assert.deepEqual(
      readDevelopmentSession({ project, sessionId: session.id }).session,
      session,
    )
    ingestActivity({ project: second.project, origin: 'live', events: [event] })
    assert.notEqual(
      listActivityEvents({ project: second.project }).events[0]?.id,
      firstEvent.id,
    )
    assert.equal(
      readDevelopmentSession({ project: second.project, sessionId: session.id }).session,
      undefined,
    )

    ingestActivity({
      project,
      origin: 'live',
      events: [{ ...event, sourceId: 'receipt-2' }],
    })
    const [earlier, later] = listActivityEvents({ project }).events
    assert.deepEqual(listActivityEvents({ project, limit: 1, after: earlier }).events, [
      later,
    ])

    const invalid = { ...event, sourceId: 'missing-session', sessionId: 'no-session' }
    assert.throws(() =>
      ingestActivity({
        project,
        origin: 'live',
        events: [invalid],
        checkpoint: { ...progress, cursor: 'uncommitted' },
      }),
    )
    closeDatabase({})
    assert.equal(readActivityCheckpoint({ project, ...progress }).cursor, 'receipt-1')
    assert.equal(listActivityEvents({ project }).events.length, 2)
  } finally {
    await Promise.all([first.cleanup(), second.cleanup()])
  }
})

test('reconciliation imports retained records incrementally and preserves durable message references', async () => {
  const fixture = await createTempRepository()
  const { project } = await resolveActivityProject({ root: fixture.root })
  const id = 'd042640e-6ada-4ed7-83db-0a5eb8a03442'
  const directory = join(projectDataDirectory({ root: fixture.root }), 'conversations')
  try {
    const original = agentConversationSchema.parse({
      schemaVersion: 1,
      id,
      typeId: 'task',
      typeName: 'Task',
      systemPrompt: 'private prompt',
      modelId: 'deepseek-flash',
      effort: 'high',
      createdAt: at,
      updatedAt: at,
      messages: [
        { id: 'old-user', role: 'user', text: 'private user content', createdAt: at },
      ],
    })
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, `${id}.json`), JSON.stringify(original))
    await writeFile(join(directory, 'broken.json'), '{invalid')
    const result = await reconcileActivity({ root: fixture.root })
    assert.equal(result.coverage, 'retained-records-only')
    assert.equal(result.failures, 1)
    assert.ok(result.imported > 1)
    const history = listActivityEvents({ project, agentId: id }).events
    assert.equal(history.length, 2)
    const historical = listActivityEvents({ project, conversationId: id }).completeness
    assert.equal(historical?.status, 'historically_reconstructed')
    assert.equal(historical?.reason, 'capture-start-unknown')
    assert.equal(historical?.firstObservedAt, at)
    assert.ok(
      history.every((event) => event.origin === 'historical' && event.occurredAt === at),
    )
    assert.equal(
      history.find((event) => event.type === 'user_message')?.reference?.id,
      'old-user',
    )
    closeDatabase({})
    const repeat = await reconcileActivity({ root: fixture.root })
    assert.equal(repeat.imported, 0)
    assert.equal(repeat.skipped, result.processed)

    await appendAgentConversationMessages({
      root: fixture.root,
      id,
      messages: [
        {
          role: 'agent',
          text: 'private reply',
          changes: [{ path: 'private-path', diff: 'private diff' }],
        },
      ],
    })
    await claimTask({
      root: fixture.root,
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'tester',
    })
    await flushActivityQueue({ root: fixture.root }).flushed
    assert.equal((await reconcileActivity({ root: fixture.root })).imported, 0)
    const live = listActivityEvents({ project }).events.filter(
      (event) => event.origin === 'live',
    )
    const fileEvent = live.find((event) => event.type === 'file_changes')
    assert.equal(fileEvent?.reference?.kind, 'conversation_message')
    assert.equal(fileEvent?.metadata?.count, 1)
    const taskEvent = live.find((event) => event.type === 'task_lifecycle_changed')
    assert.equal(taskEvent?.featureId, fixture.featureId)
    assert.equal(taskEvent?.taskId, 'T-01')
    assert.doesNotMatch(JSON.stringify(listActivityEvents({ project }).events), /private/)
  } finally {
    await fixture.cleanup()
  }
})

test('retention bounds deletion to ephemeral runtime details', async () => {
  const fixture = await projectFixture()
  try {
    const base = { version: 1 as const, source: 'agent-center-runtime', occurredAt: at }
    ingestActivity({
      project: fixture.project,
      origin: 'live',
      events: [
        { ...base, type: 'tool_activity', sourceId: 'tool' },
        { ...base, type: 'file_changes', sourceId: 'files' },
        { ...base, type: 'turn_completed', sourceId: 'turn' },
        {
          ...base,
          type: 'file_changes',
          source: 'standalone-conversation',
          sourceId: 'files',
        },
      ],
    })
    const before = '2026-04-03T00:00:00.000Z'
    assert.equal(
      pruneRedundantActivity({ project: fixture.project, before, limit: 1 }).removed,
      1,
    )
    assert.equal(pruneRedundantActivity({ project: fixture.project, before }).removed, 1)
    assert.deepEqual(
      new Set(
        listActivityEvents({ project: fixture.project }).events.map(
          (event) => event.type,
        ),
      ),
      new Set(['file_changes', 'turn_completed']),
    )
  } finally {
    await fixture.cleanup()
  }
})
