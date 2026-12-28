import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { activityDatabaseSchema } from '../src/core/activity/activityDatabaseSchema/activityDatabaseSchema'
import {
  flushActivityQueue,
  queueActivity,
} from '../src/core/activity/activityQueue/activityQueue'
import { stageActivity } from '../src/core/activity/activitySpool/activitySpool'
import { readActivityIntakeDiagnostics } from '../src/core/activity/activitySpool/activityIntakeDiagnostics/activityIntakeDiagnostics'
import {
  listActivityEvents,
  readDevelopmentSession,
} from '../src/core/activity/activityStorage/activityStorage'
import { listConversationContext } from '../src/core/activity/conversationContext/conversationContext'
import {
  activityKey,
  inspectActivityLocation,
  resolveActivityProject,
} from '../src/core/activity/projectActivity/projectActivity'
import { reconcileActivity } from '../src/core/activity/reconcileActivity/reconcileActivity'
import {
  createAgentConversation,
  deleteAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  deleteFeatureAgent,
  listFeatureAgents,
} from '../src/core/agents/featureAgents/featureAgents'
import { appendFeatureAgentMessages } from '../src/core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import {
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { runCli } from '../src/cli/runCli/runCli'
import { createRuntimeActivity } from '../src/server/agents/runtimeActivity/runtimeActivity'
import { createTempRepository } from './helpers/fixtures'

const at = '2026-04-02T12:00:00.000Z'

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'ac-reliability-'))
  const root = join(directory, 'project')
  await mkdir(root)
  return {
    directory,
    root,
    cleanup: () => rm(directory, { force: true, recursive: true }),
  }
}

test('a checkout rename keeps the ID and history while a copy with the same remote stays isolated', async () => {
  const { directory, root, cleanup } = await fixture()
  try {
    assert.equal(spawnSync('git', ['init', root]).status, 0)
    assert.equal(
      spawnSync('git', [
        '-C',
        root,
        'remote',
        'add',
        'origin',
        'https://example.invalid/group/example.git',
      ]).status,
      0,
    )
    const { project } = await resolveActivityProject({ root })
    const conversation = await createAgentConversation({
      root,
      input: { typeId: 'task' },
    })
    await appendAgentConversationMessages({
      root,
      id: conversation.id,
      messages: [{ role: 'agent', text: 'Relocation evidence' }],
    })
    await flushActivityQueue({ root }).flushed
    const [before] = listActivityEvents({ project, type: 'agent_response' }).events
    const moved = join(directory, 'renamed')
    await rename(root, moved)
    // Reusing the old path first must not steal the original history.
    await cp(moved, root, { recursive: true })
    const { project: copy } = await resolveActivityProject({ root })
    const { project: reopened } = await resolveActivityProject({ root: moved })
    assert.notEqual(copy.projectId, project.projectId)
    assert.equal(reopened.projectId, project.projectId)
    assert.equal(
      listActivityEvents({ project: reopened, type: 'agent_response' }).events[0]?.id,
      before?.id,
    )
    assert.equal(
      listConversationContext({ project: reopened, conversationId: conversation.id })
        .messages[0]?.text,
      'Relocation evidence',
    )
    assert.deepEqual(listActivityEvents({ project: copy }).events, [])
  } finally {
    await cleanup()
  }
})

test('linked Git worktrees keep independent identities and a renamed worktree retains its own history', async () => {
  const { directory, root, cleanup } = await fixture()
  try {
    assert.equal(spawnSync('git', ['init', root]).status, 0)
    assert.equal(
      spawnSync('git', [
        '-C',
        root,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        'commit',
        '--allow-empty',
        '-m',
        'Initial commit',
      ]).status,
      0,
    )
    const worktree = join(directory, 'worktree')
    assert.equal(
      spawnSync('git', ['-C', root, 'worktree', 'add', '--detach', worktree, 'HEAD'])
        .status,
      0,
    )
    const { project: main } = await resolveActivityProject({ root })
    const { project: linked } = await resolveActivityProject({ root: worktree })
    assert.notEqual(linked.projectId, main.projectId)
    const moved = join(directory, 'moved-worktree')
    assert.equal(
      spawnSync('git', ['-C', root, 'worktree', 'move', worktree, moved]).status,
      0,
    )
    const { project } = await resolveActivityProject({ root: moved })
    assert.equal(project.projectId, linked.projectId)
  } finally {
    await cleanup()
  }
})

test('v1 migration preserves existing activity, sessions and checkpoints and supports explicit relocation', async () => {
  const { directory, root, cleanup } = await fixture()
  const databasePath = process.env.AGENT_CENTER_DATABASE_PATH!
  const legacyDatabase = join(directory, 'v1.sqlite')
  try {
    process.env.AGENT_CENTER_DATABASE_PATH = legacyDatabase
    const id = activityKey({ parts: ['repository-root', root] })
    const { database } = getDatabase({
      schemas: [
        { ...activityDatabaseSchema, migrations: [activityDatabaseSchema.migrations[0]] },
      ],
    })
    database.prepare('INSERT INTO activity_projects VALUES (?, ?)').run(id, root)
    const session = { id: 'existing-session', startedAt: at }
    database
      .prepare('INSERT INTO activity_sessions VALUES (?, ?, ?, ?)')
      .run(id, session.id, at, JSON.stringify(session))
    database
      .prepare('INSERT INTO activity_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        id,
        'existing-event',
        session.id,
        null,
        null,
        'turn_completed',
        at,
        'fixture',
        'before',
        'live',
        JSON.stringify({
          version: 1,
          type: 'turn_completed',
          source: 'fixture',
          sourceId: 'before',
          occurredAt: at,
          sessionId: session.id,
        }),
      )
    database
      .prepare('INSERT INTO activity_checkpoints VALUES (?, ?, ?, ?)')
      .run(id, 'test', 'before', 'receipt')
    closeDatabase({})
    const moved = join(directory, 'moved-before-migration')
    await rename(root, moved)
    const list = await runCli({
      argv: ['activity', 'projects', '--root', moved, '--json'],
      cwd: moved,
    })
    assert.equal(list.exitCode, 0)
    assert.equal(JSON.parse(list.stdout).projects[0].projectId, id)
    const result = await runCli({
      argv: ['activity', 'reassociate', id, '--root', moved, '--json'],
      cwd: moved,
    })
    assert.equal(result.exitCode, 0, result.stderr)
    const { project } = await resolveActivityProject({ root: moved })
    assert.equal(project.projectId, id)
    assert.equal(
      readDevelopmentSession({ project, sessionId: session.id }).session?.id,
      session.id,
    )
    assert.equal(listActivityEvents({ project }).events[0]?.id, 'existing-event')
    assert.equal(
      getDatabase({})
        .database.prepare('SELECT cursor FROM activity_checkpoints WHERE project_id = ?')
        .get(id)?.cursor,
      'receipt',
    )
  } finally {
    closeDatabase({})
    process.env.AGENT_CENTER_DATABASE_PATH = databasePath
    await cleanup()
  }
})

test('preserves evicted and oversized append messages once, and explicit deletion blocks stale source replay', async () => {
  const { root, cleanup } = await fixture()
  try {
    const { project } = await resolveActivityProject({ root })
    const conversation = await createAgentConversation({
      root,
      input: { typeId: 'task' },
    })
    const messages = Array.from({ length: 225 }, (_, index) => ({
      role: 'agent' as const,
      text: `Response ${index}`,
    }))
    await appendAgentConversationMessages({ root, id: conversation.id, messages })
    const retained = await getAgentConversation({ root, id: conversation.id })
    await flushActivityQueue({ root }).flushed
    const context = listConversationContext({
      project,
      conversationId: conversation.id,
      limit: 500,
    })
    assert.equal(retained.messages.length, 200)
    assert.deepEqual(
      context.messages.map((message) => message.text),
      messages.map((message) => message.text),
    )
    assert.equal(context.completeness.sourceStatus, 'truncated')
    assert.equal(context.completeness.status, 'complete_observed_window')
    await reconcileActivity({ root })
    assert.equal(
      listConversationContext({ project, conversationId: conversation.id }).completeness
        .messageCount,
      225,
    )
    await deleteAgentConversation({ root, id: conversation.id })
    await queueActivity({
      root,
      projectBatch: () => ({
        events: [],
        messages: [
          {
            conversationId: conversation.id,
            source: 'late-capture',
            sourceId: 'late-copy',
            messageId: 'late',
            occurredAt: at,
            role: 'agent',
            text: 'Late private copy',
          },
        ],
      }),
    }).captured
    const { database: spool } = getDatabase({
      databasePath: process.env.AGENT_CENTER_ACTIVITY_SPOOL!,
    })
    assert.equal(
      spool
        .prepare(
          "SELECT COUNT(*) AS total FROM intake WHERE payload LIKE '%Late private copy%'",
        )
        .get()?.total,
      0,
    )

    const source = join(
      projectDataDirectory({ root: root }),
      'conversations',
      `${conversation.id}.json`,
    )
    await writeFile(source, JSON.stringify(retained))
    await reconcileActivity({ root, paths: [source] })
    assert.equal(
      listConversationContext({ project, conversationId: conversation.id }).completeness
        .deleted,
      true,
    )
    assert.deepEqual(
      listConversationContext({ project, conversationId: conversation.id }).messages,
      [],
    )
    assert.deepEqual(
      listActivityEvents({ project, conversationId: conversation.id }).events,
      [],
    )
  } finally {
    await cleanup()
  }
})

test('feature context survives truncation and the replacement agent after deletion has a fresh identity', async () => {
  const { root, featureId, cleanup } = await createTempRepository()
  try {
    const { project } = await resolveActivityProject({ root })
    const { activeAgentId } = await listFeatureAgents({ root, featureId })
    const messages = Array.from({ length: 215 }, (_, index) => ({
      role: 'agent' as const,
      text: `Feature response ${index}`,
    }))
    await appendFeatureAgentMessages({
      root,
      featureId,
      agentId: activeAgentId,
      messages,
    })
    await flushActivityQueue({ root }).flushed
    const context = listConversationContext({
      project,
      featureId,
      conversationId: activeAgentId,
      limit: 500,
    })
    assert.deepEqual(
      context.messages.map((message) => message.text),
      messages.map((message) => message.text),
    )
    await deleteFeatureAgent({ root, featureId, agentId: activeAgentId })
    assert.deepEqual(
      listConversationContext({ project, featureId, conversationId: activeAgentId })
        .messages,
      [],
    )
    const next = await listFeatureAgents({ root, featureId })
    assert.notEqual(next.activeAgentId, activeAgentId)
    await appendFeatureAgentMessages({
      root,
      featureId,
      agentId: next.activeAgentId,
      messages: [{ role: 'agent', text: 'Replacement' }],
    })
    await flushActivityQueue({ root }).flushed
    assert.equal(
      listConversationContext({ project, featureId, conversationId: next.activeAgentId })
        .messages[0]?.text,
      'Replacement',
    )
  } finally {
    await cleanup()
  }
})

test('durable intake survives a process restart during a primary database outage and isolates invalid records', async () => {
  const { root, directory, cleanup } = await fixture()
  const databasePath = process.env.AGENT_CENTER_DATABASE_PATH!
  try {
    const { project } = await resolveActivityProject({ root })
    const unavailable = join(directory, 'blocked.sqlite')
    await mkdir(unavailable)
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        `
      import { queueActivity, flushActivityQueue } from './src/core/activity/activityQueue/activityQueue.ts';
      const root = process.env.TEST_ACTIVITY_ROOT;
      const event = { version: 1, source: 'test-runtime', sourceId: 'completion', type: 'turn_completed', occurredAt: '${at}' };
      await queueActivity({ root, projectBatch: () => ({ events: [event, { ...event, sourceId:'bad', version:999 }, { ...event, sourceId:'orphan', sessionId:'missing' }] }) }).captured;
      await queueActivity({ root, projectBatch: () => ({ events: [event] }) }).captured;
      await flushActivityQueue({ root }).flushed;
    `,
      ],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          AGENT_CENTER_DATABASE_PATH: unavailable,
          TEST_ACTIVITY_ROOT: root,
        },
        encoding: 'utf8',
      },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readActivityIntakeDiagnostics({ root }).pendingBatches, 2)
    assert.deepEqual(listActivityEvents({ project }).events, [])
    await flushActivityQueue({ root }).flushed
    await flushActivityQueue({ root }).flushed
    const diagnostics = readActivityIntakeDiagnostics({ root })
    assert.equal(diagnostics.pendingBatches, 0)
    assert.equal(diagnostics.rejectedRecords, 2)
    assert.equal(listActivityEvents({ project }).events[0]?.sourceId, 'completion')
    assert.equal(listActivityEvents({ project }).events.length, 1)
    assert.equal(process.env.AGENT_CENTER_DATABASE_PATH, databasePath)
  } finally {
    await cleanup()
  }
})

test('a writable primary preserves activity while the staging file is unavailable', async () => {
  const { directory, root, cleanup } = await fixture()
  const spoolPath = process.env.AGENT_CENTER_ACTIVITY_SPOOL!
  try {
    const unusable = join(directory, 'not-a-spool-file')
    await mkdir(unusable)
    process.env.AGENT_CENTER_ACTIVITY_SPOOL = unusable
    const { project } = await resolveActivityProject({ root })
    const result = await queueActivity({
      root,
      projectBatch: () => ({
        events: [
          {
            version: 1,
            source: 'test',
            sourceId: 'direct',
            type: 'turn_completed',
            occurredAt: at,
          },
        ],
      }),
    }).captured
    assert.equal(result, true)
    assert.equal(listActivityEvents({ project }).events[0]?.sourceId, 'direct')
  } finally {
    process.env.AGENT_CENTER_ACTIVITY_SPOOL = spoolPath
    await cleanup()
  }
})

test('explicit reassociation replays intake from a checkout whose physical identity changed', async () => {
  const { directory, root, cleanup } = await fixture()
  try {
    const { project } = await resolveActivityProject({ root })
    const { location } = await inspectActivityLocation({ root })
    assert.equal(
      stageActivity({
        location,
        batch: {
          events: [
            {
              version: 1,
              source: 'move-fixture',
              sourceId: 'pending',
              type: 'turn_completed',
              occurredAt: at,
            },
          ],
        },
      }).staged,
      true,
    )
    const relocated = join(directory, 'replacement-inode')
    await cp(root, relocated, { recursive: true })
    await rm(root, { recursive: true })
    const { project: independent } = await resolveActivityProject({ root: relocated })
    assert.notEqual(independent.projectId, project.projectId)
    const result = await runCli({
      argv: ['activity', 'reassociate', project.projectId, '--root', relocated, '--json'],
      cwd: relocated,
    })
    assert.equal(result.exitCode, 0, result.stderr)
    const { project: reassociated } = await resolveActivityProject({ root: relocated })
    assert.equal(
      listActivityEvents({ project: reassociated }).events[0]?.sourceId,
      'pending',
    )
    assert.equal(readActivityIntakeDiagnostics({ root: relocated }).pendingBatches, 0)
    assert.deepEqual(listActivityEvents({ project: independent }).events, [])
  } finally {
    await cleanup()
  }
})

test('external source changes update completeness without reprocessing unchanged files', async () => {
  const { root, cleanup } = await fixture()
  try {
    const { project } = await resolveActivityProject({ root })
    const conversation = await createAgentConversation({
      root,
      input: { typeId: 'task' },
    })
    await appendAgentConversationMessages({
      root,
      id: conversation.id,
      messages: [{ role: 'agent', text: 'A retained transcript' }],
    })
    const source = join(
      projectDataDirectory({ root: root }),
      'conversations',
      `${conversation.id}.json`,
    )
    await reconcileActivity({ root })
    assert.deepEqual(await reconcileActivity({ root }), {
      imported: 0,
      processed: 0,
      skipped: 1,
      failures: 0,
      coverage: 'retained-records-only',
    })
    await rm(source)
    await reconcileActivity({ root, paths: [source] })
    const result = listActivityEvents({ project, conversationId: conversation.id })
    assert.equal(result.completeness?.sourceStatus, 'missing')
    assert.equal(result.completeness?.reason, 'source-missing')
    assert.equal(
      listConversationContext({ project, conversationId: conversation.id }).messages
        .length,
      1,
    )
  } finally {
    await cleanup()
  }
})

test('preserves streamed native response context once and sanitizes credential forms', async () => {
  const { root, cleanup } = await fixture()
  try {
    const { project } = await resolveActivityProject({ root })
    const activity = createRuntimeActivity({
      root,
      identity: { featureId: 'feature', agentId: 'agent-1', conversationId: 'agent-1' },
      model: { runtime: 'codex', providerName: 'OpenAI', model: 'test' },
    })
    activity.recordUserMessage({
      id: 'user',
      text: 'API_TOKEN=private-value Bearer secret-value-123',
    })
    activity.observe({
      nativeFeatureTranscript: true,
      normalized: Array.from({ length: 20 }, () => ({
        kind: 'message',
        mode: 'delta',
        text: 'chunk ',
      })),
    })
    activity.finish({ status: 'completed', observedTurn: true })
    await flushActivityQueue({ root }).flushed
    const { messages } = listConversationContext({
      project,
      featureId: 'feature',
      conversationId: 'agent-1',
    })
    assert.equal(messages.length, 2)
    assert.equal(
      messages.find((message) => message.role === 'agent')?.text,
      'chunk '.repeat(20),
    )
    assert.doesNotMatch(JSON.stringify(messages), /private-value|secret-value-123/)
    assert.ok(messages.every((message) => message.sessionId))
  } finally {
    await cleanup()
  }
})
