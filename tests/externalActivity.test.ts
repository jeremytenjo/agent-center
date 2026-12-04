import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { zstdCompressSync } from 'node:zlib'
import { permanentlyDeleteActivityContext } from '../src/core/activity/activityQueue/activityQueue'
import { listConversationContext } from '../src/core/activity/conversationContext/conversationContext'
import {
  ingestActivity,
  listActivityEvents,
  readDevelopmentSession,
} from '../src/core/activity/activityStorage/activityStorage'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import {
  createExternalAdapterRegistry,
  externalCapabilities,
} from '../src/core/activity/externalActivity/adapterRegistry/adapterRegistry'
import { antigravityAdapter } from '../src/core/activity/externalActivity/adapters/antigravity/antigravity'
import { claudeAdapter } from '../src/core/activity/externalActivity/adapters/claude/claude'
import { codexAdapter } from '../src/core/activity/externalActivity/adapters/codex/codex'
import { deepseekSqliteHistory } from '../src/core/activity/externalActivity/adapters/deepseek/utils/deepseekSqliteHistory'
import { deepseekAdapter } from '../src/core/activity/externalActivity/adapters/deepseek/deepseek'
import type { ExternalActivityAdapter } from '../src/core/activity/externalActivity/adapterContract'
import { collectExternalActivity } from '../src/core/activity/externalActivity/collectExternalActivity/collectExternalActivity'
import {
  configureExternalHook,
  readExternalSettings,
} from '../src/core/activity/externalActivity/externalConfig/externalConfig'
import {
  manageExternalIntegration,
  pollExternalIntegrations,
} from '../src/core/activity/externalActivity/manageExternalActivity/manageExternalActivity'
import {
  closeAllDatabases,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'

import { createTempRepository } from './helpers/fixtures'
import {
  featureWorktreeBranch,
  featureWorktreePath,
} from '../src/core/features/featureWorktrees/featureWorktrees'
const directory = realpathSync(mkdtempSync(join(tmpdir(), 'external-activity-')))
const state = join(directory, 'private')
process.env.AGENT_CENTER_USER_DATA = state
const stamp = '2026-11-18T15:00:00.000Z'
const run = promisify(execFile)
const registryAdapters = [
  codexAdapter,
  claudeAdapter,
  antigravityAdapter,
  deepseekAdapter,
]
after(() => {
  closeAllDatabases()
  rmSync(directory, { recursive: true, force: true })
})

function makeWorkspace(props: { name: string; git?: boolean }) {
  const root = join(directory, props.name)
  mkdirSync(root, { recursive: true })
  if (props.git) {
    execFileSync('git', ['init', '-q', '-b', 'main', root])
    execFileSync('git', [
      '-C',
      root,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-qm',
      'fixture',
      '--allow-empty',
    ])
  }
  return { root }
}

function writeLines(props: {
  path: string
  records: unknown[]
  append?: boolean
  compress?: boolean
}) {
  mkdirSync(dirname(props.path), { recursive: true })
  const data = Buffer.from(
    props.records.map((row) => JSON.stringify(row)).join('\n') + '\n',
  )
  const output = props.compress ? zstdCompressSync(data) : data
  if (props.append) appendFileSync(props.path, output)
  else writeFileSync(props.path, output)
}

function localAdapter(props: { adapter: ExternalActivityAdapter; name: string }) {
  const base = join(directory, 'transcripts', props.name)
  return {
    adapter: {
      ...props.adapter,
      transcripts: props.adapter.transcripts?.map((source, index) => ({
        ...source,
        directory: join(base, String(index)),
      })),
      hook: props.adapter.hook
        ? { ...props.adapter.hook, file: join(base, 'provider.json') }
        : undefined,
    },
    base,
  }
}

async function authorize(props: {
  adapter: ExternalActivityAdapter
  root: string
  owner?: string
}) {
  await manageExternalIntegration({ ...props, action: 'authorize' })
  await manageExternalIntegration({ adapter: props.adapter, action: 'enable' })
}

function codexRows(props: { id: string; root: string; client: 'cli' | 'vscode' }) {
  return {
    records: [
      {
        timestamp: stamp,
        type: 'session_meta',
        payload: {
          id: props.id,
          cwd: props.root,
          model_provider: 'openai',
          source: props.client === 'cli' ? 'exec' : props.client,
          originator: props.client === 'cli' ? 'codex_exec' : undefined,
        },
      },
      {
        timestamp: stamp,
        type: 'event_msg',
        payload: {
          type: 'user_message',
          message: 'Review the local project',
          client_id: 'user',
        },
      },
      {
        timestamp: stamp,
        type: 'response_item',
        payload: { type: 'function_call_output', output: 'PRIVATE_TOOL_OUTPUT' },
      },
      {
        timestamp: stamp,
        type: 'event_msg',
        payload: { type: 'agent_message', message: 'Reviewed' },
      },
    ],
  }
}

function claudeRows(props: { id: string; root: string; client: 'cli' | 'vscode' }) {
  return {
    records: [
      {
        timestamp: stamp,
        cwd: props.root,
        type: 'user',
        sessionId: props.id,
        uuid: 'u',
        entrypoint: props.client === 'cli' ? 'sdk-cli' : props.client,
        message: { role: 'user', content: 'API_TOKEN=fixtureSecret Review this file' },
      },
      {
        timestamp: stamp,
        cwd: props.root,
        type: 'assistant',
        sessionId: props.id,
        uuid: 'a',
        entrypoint: props.client === 'cli' ? 'sdk-cli' : props.client,
        message: {
          role: 'assistant',
          model: 'claude-fixture',
          content: [
            { type: 'text', text: 'Reviewed' },
            { type: 'thinking', thinking: 'PRIVATE_THINKING' },
            {
              type: 'tool_use',
              id: 'edit',
              name: 'Edit',
              input: { file_path: join(props.root, 'src/file.ts'), secret: 'SECRET' },
            },
            {
              type: 'tool_use',
              id: 'evil-edit',
              name: 'Edit',
              input: { file_path: '/outside' },
            },
          ],
        },
      },
    ],
  }
}

function fixtureAdapter(props: { root: string; sourceFile: string }) {
  const adapter: ExternalActivityAdapter = {
    version: 1,
    id: 'future-fixture',
    harness: 'future-harness',
    defaultProvider: 'other-provider',
    clients: [{ id: 'test', live: false, historical: true }],
    detect: () => ({ clients: [{ id: 'test', installed: true }] }),
    history: [
      {
        id: 'structured-history',
        version: 1,
        kind: 'structured',
        path: props.sourceFile,
        open: async () => ({
          history: {
            sessions: [
              {
                key: 'future-native',
                identity: {
                  id: 'future-native',
                  cwd: props.root,
                  startedAt: stamp,
                  client: 'test',
                },
                read: async ({ cursor }) => {
                  if (cursor === 'fixture-complete') return {}
                  const { text } = JSON.parse(readFileSync(props.sourceFile, 'utf8'))
                  return {
                    page: {
                      cursor: 'fixture-complete',
                      records: [
                        {
                          ordinal: 0,
                          record: {
                            type: 'conversation_started',
                            at: stamp,
                            id: 'start',
                          },
                        },
                        {
                          ordinal: 1,
                          record: {
                            type: 'user_message',
                            at: stamp,
                            id: 'message',
                            text,
                          },
                        },
                      ],
                      read: 2,
                      observedStart: true,
                      done: true,
                    },
                  }
                },
              },
            ],
            close: () => {},
          },
        }),
      },
    ],
  }
  return { adapter }
}

test('compatibility contract registers adapters with different capabilities and a future harness', async () => {
  const { root } = makeWorkspace({ name: 'future-project' })
  const sourceFile = join(directory, 'structured-history.json')
  const { adapter } = fixtureAdapter({ root, sourceFile })
  const { adapters } = createExternalAdapterRegistry({
    adapters: [...registryAdapters, adapter],
  })
  assert.equal(adapters.size, 5)
  adapters.forEach((adapter, key) => {
    assert.equal(adapter.version, 1)
    assert.equal(adapter.id, key)
    assert.ok(
      adapter.detect().clients.every((client) => typeof client.installed === 'boolean'),
    )
    if (adapter.parse) assert.deepEqual(adapter.parse({ record: null }), {})
    const { capabilities } = externalCapabilities({ adapter })
    assert.equal(capabilities.lifecycleHooks, Boolean(adapter.hook))
    assert.equal(capabilities.artifacts, false)
  })
  assert.equal(externalCapabilities({ adapter }).capabilities.liveCapture, false)
  assert.throws(
    () => createExternalAdapterRegistry({ adapters: [adapter, adapter] }),
    /duplicate/,
  )
  await authorize({ adapter, root })
  writeFileSync(sourceFile, JSON.stringify({ text: 'Request for an unknown agent' }))
  const { settings } = await readExternalSettings()
  assert.equal(
    (
      await collectExternalActivity({
        adapter: adapters.get(adapter.id)!,
        settings,
        cwd: root,
      })
    ).messages,
    1,
  )
  const { project } = await resolveActivityProject({ root })
  const { events } = listActivityEvents({ project })
  const session = readDevelopmentSession({ project, sessionId: events[0].sessionId! })
  assert.equal(session.session?.harness, 'future-harness')
  assert.equal(session.session?.nativeSessionId, 'future-native')
  assert.equal(session.session?.provider, 'other-provider')
  assert.equal(
    (await collectExternalActivity({ adapter, settings, cwd: root })).unchanged,
    1,
  )
})

test('local Codex and Claude CLI and VS Code fixtures keep client identity independent', async () => {
  const { root } = makeWorkspace({ name: 'clients', git: true })
  const nested = join(root, 'subdir')
  mkdirSync(nested)
  const codex = localAdapter({ adapter: codexAdapter, name: 'codex-clients' })
  const claude = localAdapter({ adapter: claudeAdapter, name: 'claude-clients' })
  await authorize({ adapter: codex.adapter, root })
  await authorize({ adapter: claude.adapter, root })
  for (const client of ['cli', 'vscode'] as const) {
    writeLines({
      path: join(codex.base, '0', `rollout-${client}.jsonl`),
      ...codexRows({ client, root: nested, id: `codex-${client}` }),
    })
    writeLines({
      path: join(claude.base, '0', 'project', `${client}.jsonl`),
      ...claudeRows({ client, root: nested, id: `claude-${client}` }),
    })
  }
  const { settings } = await readExternalSettings()
  const results = await Promise.all(
    [codex.adapter, claude.adapter].map((adapter) =>
      collectExternalActivity({ adapter, settings, cwd: root }),
    ),
  )
  assert.deepEqual(
    results.map((result) => result.messages),
    [4, 4],
  )
  const { project } = await resolveActivityProject({ root })
  const { events } = listActivityEvents({ project })
  assert.deepEqual(
    [...new Set(events.map((event) => `${event.harness}:${event.client}`))].sort(),
    ['claude-code:cli', 'claude-code:vscode', 'codex:cli', 'codex:vscode'],
  )
  const claudeUser = events.find(
    (event) => event.harness === 'claude-code' && event.type === 'user_message',
  )!
  const { messages } = listConversationContext({
    project,
    conversationId: claudeUser.conversationId!,
  })
  assert.match(messages[0].text, /Redacted credential/)
  assert.doesNotMatch(JSON.stringify(messages), /fixtureSecret|PRIVATE_THINKING/)
  assert.equal(
    events.filter((event) => event.reference?.kind === 'workspace_file').length,
    2,
  )
})

test('Claude session titles are recorded and a renamed title outranks generated ones', async () => {
  const { root } = makeWorkspace({ name: 'claude-titles', git: true })
  const claude = localAdapter({ adapter: claudeAdapter, name: 'claude-titles' })
  await authorize({ adapter: claude.adapter, root })
  const path = join(claude.base, '0', 'project', 'titled.jsonl')
  const rows = claudeRows({ client: 'vscode', root, id: 'claude-titled' }).records
  writeLines({
    path,
    records: [
      rows[0],
      { type: 'ai-title', aiTitle: 'Generated title', sessionId: 'claude-titled' },
      {
        type: 'custom-title',
        customTitle: 'Creator offer ghosting',
        sessionId: 'claude-titled',
      },
      rows[1],
      { type: 'ai-title', aiTitle: 'Later generated title', sessionId: 'claude-titled' },
    ],
  })
  const { settings } = await readExternalSettings()
  await collectExternalActivity({ adapter: claude.adapter, settings, cwd: root })
  const { project } = await resolveActivityProject({ root })
  const { database } = getDatabase({ repositoryRoot: root })
  assert.deepEqual(
    database
      .prepare(
        "SELECT title FROM activity_coverage WHERE project_id = ? AND conversation_id LIKE 'external:%'",
      )
      .all(project.projectId)
      .map((row) => row.title),
    ['Creator offer ghosting'],
  )
})

test('Antigravity defers transcripts without workspace evidence and records omitted response text', async () => {
  const { root } = makeWorkspace({ name: 'antigravity-fixture', git: true })
  const { adapter, base } = localAdapter({
    adapter: antigravityAdapter,
    name: 'antigravity',
  })
  await authorize({ adapter, root })
  const path = join(
    base,
    '0',
    'native-ag',
    '.system_generated',
    'logs',
    'transcript.jsonl',
  )
  writeLines({
    path,
    records: [
      { created_at: stamp, step_index: 0, type: 'USER_INPUT', content: 'Check the tree' },
      {
        created_at: stamp,
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        thinking: 'SECRET',
        model: 'model-x',
      },
    ],
  })
  let saved = await readExternalSettings()
  assert.equal(
    (await collectExternalActivity({ adapter, ...saved, cwd: root })).unresolved,
    1,
  )
  await manageExternalIntegration({
    adapter,
    action: 'bind',
    root,
    nativeSession: 'native-ag',
    client: 'ide',
  })
  saved = await readExternalSettings()
  const imported = await collectExternalActivity({ adapter, ...saved, cwd: root })
  assert.equal(imported.messages, 1)
  assert.equal(imported.incomplete, 1)
  const { project } = await resolveActivityProject({ root })
  const event = listActivityEvents({ project }).events[0]
  assert.equal(event.client, 'ide')
  const context = listConversationContext({
    project,
    conversationId: event.conversationId!,
  })
  assert.equal(context.completeness.sourceStatus, 'truncated')
  assert.doesNotMatch(JSON.stringify(context), /SECRET/)
  const { delivery } = adapter.hook!.read({
    input: {
      hookEventName: 'Stop',
      conversationId: 'native-ag',
      cwd: root,
      workspacePaths: [root],
      transcriptPath: path,
      fullyIdle: true,
      executionNum: 2,
      terminationReason: 'NO_TOOL_CALL',
    },
  })
  assert.ok(delivery)
  assert.equal(
    (await collectExternalActivity({ adapter, ...saved, cwd: root, delivery })).failed,
    0,
  )
  assert.equal(
    listActivityEvents({ project }).events.filter(
      (item) => item.type === 'turn_completed',
    ).length,
    1,
  )
})

test('DeepSeek v4 compressed log reads appended frames, preserves ordering, and skips unchanged files', async () => {
  const { root } = makeWorkspace({ name: 'dsh-project' })
  const { adapter, base } = localAdapter({ adapter: deepseekAdapter, name: 'dsh' })
  await authorize({ adapter, root })
  const path = join(base, '1', 'workspace', 'session-native', 'session.v4.jsonl.zstd')
  const time = Date.parse(stamp)
  writeLines({
    path,
    compress: true,
    records: [
      {
        type: 'session',
        version: 4,
        id: 'native',
        createdAt: time,
        cwd: root,
        delegationDepth: 0,
      },
      {
        type: 'request/context',
        seq: 0,
        time,
        data: { provider: 'custom-provider', model: 'custom-model' },
      },
      {
        type: 'user/message',
        seq: 1,
        time,
        data: { id: 'u', content: [{ type: 'text', text: 'First' }] },
      },
    ],
  })
  const { project } = await resolveActivityProject({ root })
  ingestActivity({
    project,
    origin: 'live',
    events: [],
    sessions: [
      {
        id: 'internal-run',
        startedAt: stamp,
        client: 'agent-center',
        harness: 'dsh',
        nativeSessionId: 'already-internal',
      },
    ],
  })
  writeLines({
    path: join(base, '0', 'workspace', 'session-internal', 'session.v4.jsonl'),
    records: [
      {
        type: 'session',
        version: 4,
        id: 'already-internal',
        createdAt: time,
        cwd: root,
        delegationDepth: 0,
      },
      {
        type: 'user/message',
        seq: 1,
        time,
        data: {
          id: 'internal-u',
          content: [{ type: 'text', text: 'Already captured internally' }],
        },
      },
    ],
  })
  const { settings } = await readExternalSettings()
  assert.equal(
    (await collectExternalActivity({ adapter, settings, cwd: root })).messages,
    1,
  )
  writeLines({
    path,
    append: true,
    compress: true,
    records: [
      {
        type: 'assistant/message',
        seq: 2,
        time,
        data: { message: { id: 'a', content: [{ type: 'text', text: 'Second' }] } },
      },
    ],
  })
  assert.equal(
    (await collectExternalActivity({ adapter, settings, cwd: root })).messages,
    1,
  )
  const clean = await collectExternalActivity({ adapter, settings, cwd: root })
  assert.equal(clean.unchanged, 1)
  assert.equal(clean.records, 0)
  assert.equal(clean.unresolved, 1)
  const { events } = listActivityEvents({ project })
  const { messages } = listConversationContext({
    project,
    conversationId: events[0].conversationId!,
  })
  assert.deepEqual(
    messages.map((message) => message.text),
    ['First', 'Second'],
  )
  assert.equal(
    events.find((event) => event.type === 'agent_response')?.provider,
    'custom-provider',
  )
})

test('DeepSeek schema 3 reads active WAL incrementally and deduplicates previously imported JSONL', async () => {
  const { root } = makeWorkspace({ name: 'sqlite-workspace', git: true })
  const { adapter: local, base } = localAdapter({
    adapter: deepseekAdapter,
    name: 'sqlite',
  })
  const { source } = deepseekSqliteHistory({ root: base, parse: deepseekAdapter.parse! })
  const adapter = { ...local, history: [source] }
  mkdirSync(dirname(source.path!), { recursive: true })
  const writer = new DatabaseSync(source.path!)
  const nativeId = 'native-deepseek'
  const createdAt = Date.parse(stamp)
  const header = { version: 4, id: nativeId, cwd: root, isSeeded: false, createdAt }
  const first = {
    id: 'user-native',
    content: [{ type: 'text', text: 'Initial request' }],
  }
  const second = {
    message: {
      id: 'assistant-native',
      content: [{ type: 'text', text: 'Appended answer' }],
    },
  }
  const scan = async (transcript?: string) =>
    collectExternalActivity({
      adapter,
      cwd: root,
      ...(await readExternalSettings()),
      transcript,
    })
  try {
    writer.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA application_id=1146310723;
      PRAGMA user_version=3;
      CREATE TABLE segments (segment_id INTEGER PRIMARY KEY, segment_uuid TEXT, parent_id INTEGER, base_seq INTEGER);
      CREATE TABLE sessions (
        session_key INTEGER PRIMARY KEY, session_id TEXT, header TEXT, head_segment_id INTEGER, inherited_count INTEGER,
        cwd TEXT GENERATED ALWAYS AS (json_extract(header, '$.cwd')), parent_session TEXT GENERATED ALWAYS AS (json_extract(header, '$.parentSession')),
        origin TEXT GENERATED ALWAYS AS (json_extract(header, '$.origin'))
      );
      CREATE TABLE cold_segments (segment_id INTEGER PRIMARY KEY);
      CREATE TABLE events (segment_id INTEGER, seq INTEGER, type TEXT, time INTEGER, codec INTEGER, data ANY, PRIMARY KEY(segment_id, seq)) STRICT;
      INSERT INTO segments VALUES (1, 'original-segment', NULL, 0);
    `)
    writer
      .prepare(
        'INSERT INTO sessions (session_key, session_id, header, head_segment_id, inherited_count) VALUES (1, ?, ?, 1, 0)',
      )
      .run(nativeId, JSON.stringify(header))
    const insert = writer.prepare('INSERT INTO events VALUES (1, ?, ?, ?, ?, ?)')
    insert.run(0, 'user/message', createdAt, 0, JSON.stringify(first))
    const log = join(base, '0', 'project', 'session-migration', 'session.v4.jsonl')
    writeLines({
      path: log,
      records: [
        { ...header, type: 'session' },
        { type: 'user/message', seq: 0, time: createdAt, data: first },
      ],
    })
    await authorize({ adapter, root })
    assert.equal((await scan(log)).messages, 1)
    writer.exec('BEGIN IMMEDIATE')
    insert.run(
      1,
      'assistant/message',
      createdAt + 1,
      1,
      zstdCompressSync(Buffer.from(JSON.stringify(second))),
    )
    const wal = await scan(source.path)
    assert.equal(wal.failed, 0)
    assert.equal(wal.records, 1)
    writer.exec('COMMIT')
    insert.run(
      2,
      'user/message',
      createdAt + 2,
      0,
      JSON.stringify({
        source: { kind: 'runtime-context' },
        content: 'Injected session context',
      }),
    )
    const appended = await scan(source.path)
    assert.equal(appended.failed, 0)
    assert.equal(appended.records, 2)
    assert.equal(appended.messages, 1)
    const { project } = await resolveActivityProject({ root })
    const { events } = listActivityEvents({ project })
    const context = listConversationContext({
      project,
      conversationId: events[0].conversationId!,
    })
    assert.deepEqual(
      context.messages.map((message) => message.messageId),
      ['user-native', 'assistant-native'],
    )
    assert.equal((await scan(source.path)).records, 0)
    await permanentlyDeleteActivityContext({
      root,
      conversationId: events[0].conversationId!,
    })
    insert.run(
      3,
      'user/message',
      createdAt + 3,
      0,
      JSON.stringify({
        id: 'after-delete',
        content: 'A stale native replay',
      }),
    )
    assert.equal((await scan(source.path)).failed, 0)
    assert.equal(
      listConversationContext({ project, conversationId: events[0].conversationId! })
        .completeness.deleted,
      true,
    )
    assert.equal(listActivityEvents({ project }).events.length, 0)
    writer.exec('PRAGMA user_version=4')
    assert.deepEqual((await scan(source.path)).issues, {
      'unsupported-deepseek-sqlite-schema-v4': 1,
    })
    assert.equal(writer.prepare('PRAGMA user_version').get()?.user_version, 4)
  } finally {
    writer.close()
  }
})

test('read boundaries survive malformed records, truncation, replacement, and repository moves', async () => {
  const { root } = makeWorkspace({ name: 'rotation-project', git: true })
  const { base, adapter } = localAdapter({ adapter: codexAdapter, name: 'rotation' })
  await authorize({ adapter, root })
  const path = join(base, '0', 'rollout-rotation.jsonl')
  const { records } = codexRows({ client: 'cli', root, id: 'rotation' })
  writeLines({ path, records })
  const later = {
    timestamp: stamp,
    type: 'event_msg',
    payload: { type: 'user_message', client_id: 'next', message: 'Next' },
  }
  const json = JSON.stringify(later)
  appendFileSync(path, 'malformed\n' + json.slice(0, 20))
  const { settings } = await readExternalSettings()
  const first = await collectExternalActivity({ adapter, settings, cwd: root })
  assert.equal(first.messages, 2)
  assert.equal(first.malformed, 1)
  appendFileSync(path, json.slice(20) + '\n')
  assert.equal(
    (await collectExternalActivity({ adapter, settings, cwd: root })).messages,
    1,
  )
  const { project } = await resolveActivityProject({ root })
  const event = listActivityEvents({ project }).events[0]
  writeLines({ path, records: records.slice(0, 2) })
  assert.equal(
    (await collectExternalActivity({ adapter, settings, cwd: root })).incomplete,
    1,
  )
  const nextRoot = root + '-moved'
  renameSync(root, nextRoot)
  renameSync(path, path + '.old')
  writeLines({
    path,
    records: [
      ...codexRows({ client: 'cli', root: nextRoot, id: 'rotation' }).records,
      later,
    ],
  })
  assert.equal(
    (await collectExternalActivity({ adapter, settings, cwd: nextRoot })).failed,
    0,
  )
  const moved = await resolveActivityProject({ root: nextRoot })
  assert.equal(moved.project.projectId, project.projectId)
  const { completeness } = listConversationContext({
    project: moved.project,
    conversationId: event.conversationId!,
  })
  assert.equal(completeness.messageCount, 3)
  assert.equal(completeness.sourceStatus, 'truncated')
})

test('explicit linked checkout ownership excludes independent clones, even with the same Git remote', async () => {
  const { root } = makeWorkspace({ name: 'worktree-owner', git: true })
  const linked = join(directory, 'linked-worktree')
  const clone = join(directory, 'standalone-clone')
  execFileSync('git', ['-C', root, 'worktree', 'add', '-q', '-b', 'linked', linked])
  execFileSync('git', ['clone', '-q', root, clone])
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', root])
  const { adapter, base } = localAdapter({ adapter: codexAdapter, name: 'worktree' })
  await authorize({ adapter, root: linked, owner: root })
  await assert.rejects(
    manageExternalIntegration({ adapter, action: 'authorize', root: clone, owner: root }),
    /distinct linked/,
  )
  writeLines({
    path: join(base, '0', 'rollout-linked.jsonl'),
    ...codexRows({ id: 'linked', root: linked, client: 'cli' }),
  })
  writeLines({
    path: join(base, '0', 'rollout-clone.jsonl'),
    ...codexRows({ id: 'clone', root: clone, client: 'cli' }),
  })
  const { settings } = await readExternalSettings()
  const result = await collectExternalActivity({ adapter, settings, cwd: linked })
  assert.equal(result.messages, 2)
  assert.equal(result.unresolved, 1)
  const { project } = await resolveActivityProject({ root })
  const { events } = listActivityEvents({ project })
  assert.ok(
    events.every((event) => event.nativeSessionId === 'linked' && event.workspaceId),
  )
  assert.notEqual(
    (await resolveActivityProject({ root: clone })).project.projectId,
    project.projectId,
  )
})

test('registered and trusted policies discover new checkouts, respect boundaries and persist revocations', async () => {
  const group = join(directory, 'trusted-policy')
  const { root } = makeWorkspace({ name: 'trusted-policy/first', git: true })
  const { root: unrelated } = makeWorkspace({ name: 'outside-policy', git: true })
  const { root: nested } = makeWorkspace({
    name: 'trusted-policy/first/nested',
    git: true,
  })
  const { root: sibling } = makeWorkspace({ name: 'trusted-policy-sibling', git: true })
  symlinkSync(unrelated, join(group, 'outside-link'))
  symlinkSync(group, join(directory, 'trusted-target'))
  const { adapter, base } = localAdapter({ adapter: codexAdapter, name: 'policy' })
  const adapters = new Map([[adapter.id, adapter]])
  const registeredFile = join(state, 'projects.json')
  const scan = async (cwd: string) =>
    collectExternalActivity({
      adapter,
      cwd,
      ...(await readExternalSettings()),
    })
  const select = (scope: string, trustedDirectories?: string[]) =>
    manageExternalIntegration({
      action: 'policy',
      adapter,
      scope,
      trustedDirectories,
    })
  await manageExternalIntegration({ action: 'enable', adapter })
  const projects = (roots: string[]) =>
    writeFileSync(
      registeredFile,
      JSON.stringify({
        projects: roots.map((path) => ({ name: path, path })),
      }),
    )
  const transcript = (name: string, path: string) =>
    writeLines({
      path: join(base, '0', `rollout-${name}.jsonl`),
      ...codexRows({ id: name, root: path, client: 'cli' }),
    })
  try {
    transcript('registered', root)
    await select('registered')
    projects([root])
    assert.equal((await scan(root)).messages, 2)
    assert.equal((await scan(nested)).state, 'unauthorized-workspace')
    projects([])
    assert.equal((await scan(root)).state, 'unauthorized-workspace')
    await select('trusted', [join(directory, 'trusted-target')])
    assert.equal(
      (await scan(join(group, 'outside-link'))).state,
      'unauthorized-workspace',
    )
    assert.equal((await scan(sibling)).state, 'unauthorized-workspace')
    const { root: added } = makeWorkspace({ name: 'trusted-policy/new', git: true })
    transcript('new', added)
    assert.equal(
      (await pollExternalIntegrations({ adapters })).reports.find(
        (report) => report.root === added,
      )?.result.state,
      'enabled',
    )
    await manageExternalIntegration({ action: 'revoke', adapter, root: added })
    assert.equal((await scan(added)).state, 'unauthorized-workspace')
    assert.ok(
      !(await pollExternalIntegrations({ adapters })).reports.some(
        (report) => report.root === added,
      ),
    )
    await manageExternalIntegration({ action: 'authorize', adapter, root: added })
    assert.equal((await scan(added)).state, 'enabled')
    await manageExternalIntegration({ action: 'revoke', adapter, root: added })
    renameSync(group, group + '-moved')
    const { root: replacement } = makeWorkspace({
      name: 'trusted-policy/replacement',
      git: true,
    })
    assert.equal((await scan(replacement)).state, 'unauthorized-workspace')
  } finally {
    rmSync(registeredFile, { force: true })
    await select('individual')
  }
})

test('native sessions follow verified feature worktrees and missing sources retain their covered messages', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const root = realpathSync(fixture.root)
    execFileSync('git', ['init', '-q', '-b', 'main', root])
    execFileSync('git', ['-C', root, 'add', 'features'])
    execFileSync('git', [
      '-C',
      root,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-qm',
      'fixture',
    ])
    const linked = featureWorktreePath({ root, featureId: fixture.featureId })
    execFileSync('git', [
      '-C',
      root,
      'worktree',
      'add',
      '-q',
      '-b',
      featureWorktreeBranch({ featureId: fixture.featureId }),
      linked,
    ])
    const { base, adapter } = localAdapter({
      adapter: codexAdapter,
      name: 'feature-worktree',
    })
    await authorize({ adapter, root })
    await manageExternalIntegration({
      action: 'policy',
      adapter,
      scope: 'individual',
      inheritWorktrees: true,
    })
    const path = join(base, '0', 'rollout-feature.jsonl')
    writeLines({
      path,
      ...codexRows({ root: linked, id: 'feature-worktree', client: 'cli' }),
    })
    const { settings } = await readExternalSettings()
    const selected = await collectExternalActivity({ adapter, settings, cwd: linked })
    assert.equal(selected.messages, 2)
    const { project } = await resolveActivityProject({ root })
    const activity = listActivityEvents({ project, featureId: fixture.featureId })
    assert.ok(activity.events.length > 0)
    const conversationId = activity.events[0].conversationId!
    const { messages } = listConversationContext({
      project,
      conversationId,
      featureId: fixture.featureId,
    })
    assert.equal(messages.length, 2)
    rmSync(path)
    assert.equal(
      (await collectExternalActivity({ adapter, settings, cwd: linked })).missing,
      1,
    )
    const context = listConversationContext({
      project,
      conversationId,
      featureId: fixture.featureId,
    })
    assert.equal(context.completeness.sourceStatus, 'missing')
    assert.equal(context.messages.length, 2)
    const codexHome = join(base, 'provider-home')
    const livePath = join(codexHome, 'sessions', '2026', 'rollout-feature-live.jsonl')
    writeLines({
      path: livePath,
      ...codexRows({ id: 'feature-live', root: linked, client: 'cli' }),
    })
    await run(
      process.execPath,
      [
        '--import',
        'tsx',
        'src/cli/ac.ts',
        'activity',
        'external',
        'install',
        'codex',
        '--confirm-hooks',
      ],
      { env: { ...process.env, CODEX_HOME: codexHome } },
    )
    const { command } = JSON.parse(readFileSync(join(codexHome, 'hooks.json'), 'utf8'))
      .hooks.Stop[0].hooks[0]
    const diagnostics = execFileSync('/bin/sh', ['-c', `{\n${command}\n} 2>&1`], {
      input: JSON.stringify({
        hook_event_name: 'Stop',
        session_id: 'feature-live',
        cwd: linked,
        transcript_path: livePath,
      }),
      encoding: 'utf8',
    })
    assert.equal(diagnostics, '')
    assert.ok(
      listActivityEvents({ project, featureId: fixture.featureId }).events.some(
        (event) => event.nativeSessionId === 'feature-live' && event.origin === 'live',
      ),
    )
    await manageExternalIntegration({ adapter, action: 'revoke', root: linked })
    const revoked = await readExternalSettings()
    assert.equal(
      (await collectExternalActivity({ adapter, ...revoked, cwd: linked })).state,
      'unauthorized-workspace',
    )
    await manageExternalIntegration({ action: 'policy', adapter, scope: 'individual' })
  } finally {
    await fixture.cleanup()
  }
})

test('closed-app CLI capture preserves user hooks, stages failures, replays idempotently and respects deletion', async (t) => {
  const { root } = makeWorkspace({ name: 'cli-project', git: true })
  const codex = join(directory, 'isolated-codex')
  const live = join(codex, 'sessions', '2026', 'rollout-cli.jsonl')
  const hookFile = join(codex, 'hooks.json')
  const original = {
    unrelated: { value: true },
    hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo user' }] }] },
  }
  writeLines({ path: live, ...codexRows({ id: 'cli-session', root, client: 'cli' }) })
  writeFileSync(hookFile, JSON.stringify(original))
  const env = { ...process.env, CODEX_HOME: codex }
  const cli = async (
    args: string[],
    options?: { env?: NodeJS.ProcessEnv; input?: string },
  ) => {
    if (options?.input) {
      const path = join(directory, 'hook-input.json')
      writeFileSync(path, options.input)
      const { stdout } = await run(
        '/bin/sh',
        [
          '-c',
          'exec "$@" < "$INPUT_FILE"',
          'fixture',
          process.execPath,
          '--import',
          'tsx',
          'src/cli/ac.ts',
          ...args,
          '--json',
        ],
        { env: { ...env, ...options.env, INPUT_FILE: path } },
      )
      return { data: JSON.parse(stdout) }
    }
    const { stdout } = await run(
      process.execPath,
      ['--import', 'tsx', 'src/cli/ac.ts', ...args, '--json'],
      { env: { ...env, ...options?.env } },
    )
    return { data: JSON.parse(stdout) }
  }
  const external = ['activity', 'external']
  await cli([...external, 'authorize', 'codex', '--root', root])
  await cli([...external, 'enable', 'codex'])
  await assert.rejects(cli([...external, 'install', 'codex']))
  assert.deepEqual(JSON.parse(readFileSync(hookFile, 'utf8')), original)
  await cli([...external, 'install', 'codex', '--confirm-hooks'])
  const installed = JSON.parse(readFileSync(hookFile, 'utf8'))
  const command = installed.hooks.Stop[1].hooks[0].command as string
  assert.deepEqual(installed.hooks.Stop[0], original.hooks.Stop[0])
  assert.equal(
    (await cli([...external, 'install', 'codex', '--confirm-hooks'])).data.changed,
    false,
  )
  assert.match(command, /activity' 'external' 'ingest' 'codex'/)
  const input = JSON.stringify({
    session_id: 'cli-session',
    cwd: root,
    transcript_path: live,
    hook_event_name: 'Stop',
  })
  const artifact = join(state, 'external-hook', 'external-hook.mjs')
  renameSync(artifact, artifact + '.moved')
  const stale = await cli([...external, 'status', 'codex'])
  assert.equal(stale.data.integration.hook.stale, true)
  assert.equal(stale.data.integration.hook.artifactMissing, true)
  await assert.rejects(cli([...external, 'repair', 'codex']))
  await cli([...external, 'repair', 'codex', '--confirm-hooks'])
  const repaired = await cli([...external, 'status', 'codex'])
  assert.equal(repaired.data.integration.hook.stale, false)
  assert.deepEqual(
    JSON.parse(readFileSync(hookFile, 'utf8')).hooks.Stop[0],
    original.hooks.Stop[0],
  )
  const primaryUnavailable = join(directory, 'broken-primary')
  mkdirSync(primaryUnavailable)
  assert.equal(
    (
      await cli([...external, 'ingest', 'codex'], {
        input,
        env: { AGENT_CENTER_DATABASE_PATH: primaryUnavailable },
      })
    ).data.pending,
    true,
  )
  assert.equal((await cli(['activity', 'status', '--root', root])).data.pendingBatches, 1)
  assert.equal(
    (await cli([...external, 'reconcile', 'codex', '--root', root])).data.unchanged,
    1,
  )
  const startHook = performance.now()
  const invocation = execFileSync('/bin/sh', ['-c', command], {
    cwd: root,
    input,
    encoding: 'utf8',
  })
  t.diagnostic(
    `Closed-app hook launch and unchanged-session capture: ${(performance.now() - startHook).toFixed(1)} ms.`,
  )
  assert.equal(invocation, '')
  const { project } = await resolveActivityProject({ root })
  const event = listActivityEvents({ project }).events[0]
  assert.equal(event.origin, 'live')
  const retrieved = await cli([
    'activity',
    'context',
    event.conversationId!,
    '--root',
    root,
  ])
  assert.equal(retrieved.data.completeness.messageCount, 2)
  await cli([
    'activity',
    'delete-context',
    event.conversationId!,
    '--root',
    root,
    '--confirm-human',
  ])
  await cli([...external, 'import', 'codex', '--root', root, '--since', '2026-11-01'])
  await cli([...external, 'ingest', 'codex'], { input })
  assert.equal(
    (await cli(['activity', 'context', event.conversationId!, '--root', root])).data
      .completeness.deleted,
    true,
  )
  assert.equal(listActivityEvents({ project }).events.length, 0)
  const parallelStart = performance.now()
  const parallelPaths = [0, 1, 2, 3].map((index) => {
    const path = join(codex, 'sessions', '2026', `rollout-concurrent-${index}.jsonl`)
    const id = `concurrent-${index}`
    writeLines({ path, ...codexRows({ id, root, client: 'cli' }) })
    return { path, id }
  })
  const parallel = await Promise.all(
    parallelPaths.map(async ({ id, path }) => {
      const delivery = {
        session_id: id,
        cwd: root,
        transcript_path: path,
        hook_event_name: 'Stop',
      }
      const file = join(directory, `${id}-input.json`)
      writeFileSync(file, JSON.stringify(delivery))
      return run('/bin/sh', ['-c', `exec /bin/sh -c "$COMMAND" < "$INPUT_FILE"`], {
        cwd: root,
        env: { ...env, COMMAND: command, INPUT_FILE: file },
        timeout: 5000,
      })
    }),
  )
  assert.ok(parallel.every((result) => result.stdout === '' && result.stderr === ''))
  await cli([...external, 'reconcile', 'codex', '--root', root])
  assert.equal(
    listActivityEvents({ project }).events.filter((item) => item.type === 'user_message')
      .length,
    4,
  )
  t.diagnostic(
    `Four concurrent hook subprocesses and recovery: ${(performance.now() - parallelStart).toFixed(1)} ms.`,
  )
  await cli([...external, 'disable', 'codex'])
  assert.equal(
    (await cli([...external, 'ingest', 'codex'], { input })).data.state,
    'disabled-or-unsupported',
  )
  await cli([...external, 'remove', 'codex', '--confirm-hooks'])
  assert.deepEqual(JSON.parse(readFileSync(hookFile, 'utf8')), original)
})

test('namespaced Antigravity hooks preserve existing hook families', async () => {
  const { adapter } = localAdapter({ adapter: antigravityAdapter, name: 'hook-config' })
  const file = adapter.hook!.file
  mkdirSync(dirname(file), { recursive: true })
  const original = { user: { Stop: [{ type: 'command', command: 'printf user' }] } }
  writeFileSync(file, JSON.stringify(original))
  await configureExternalHook({ adapter, authorized: true, command: ':' })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).user, original.user)
  await configureExternalHook({ adapter, authorized: true })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), original)
})

test('representative external history measures 8,000 messages and unchanged scans', async (t) => {
  const { adapter, base } = localAdapter({ adapter: codexAdapter, name: 'perf' })
  // Isolate the size measurement from the other service and lifecycle fixtures.
  const original = process.env.AGENT_CENTER_DATABASE_PATH
  const database = join(directory, 'benchmark', 'activity.sqlite')
  process.env.AGENT_CENTER_DATABASE_PATH = database
  try {
    const workspaces = [0, 1, 2, 3].map((index) =>
      makeWorkspace({ name: `benchmark-${index}` }),
    )
    for (const [index, { root }] of workspaces.entries()) {
      await authorize({ adapter, root })
      const records = [
        codexRows({ client: 'cli', root, id: `benchmark-${index}` }).records[0],
        ...Array.from({ length: 2000 }, (_, message) => ({
          timestamp: stamp,
          type: 'event_msg',
          payload: {
            type: message % 2 ? 'user_message' : 'agent_message',
            client_id: String(message),
            message: `Activity message ${message}. ${'A realistic description of changes to a local TypeScript project. '.repeat(9)}`,
          },
        })),
      ]
      writeLines({ path: join(base, '0', `rollout-${index}.jsonl`), records })
    }
    const { settings } = await readExternalSettings()
    const start = performance.now()
    const first = await Promise.all(
      workspaces.map(({ root: cwd }) =>
        collectExternalActivity({ adapter, settings, cwd }),
      ),
    )
    const initialMs = performance.now() - start
    assert.equal(
      first.reduce((sum, item) => sum + item.messages, 0),
      8000,
    )
    const startUnchanged = performance.now()
    const steady = await Promise.all(
      workspaces.map(({ root: cwd }) =>
        collectExternalActivity({ adapter, settings, cwd }),
      ),
    )
    const unchangedMs = performance.now() - startUnchanged
    assert.equal(
      steady.every(
        (item) => item.unchanged === 1 && item.messages === 0 && item.records === 0,
      ),
      true,
    )
    const incremental = performance.now()
    writeLines({
      path: join(base, '0', 'rollout-0.jsonl'),
      append: true,
      records: [
        {
          timestamp: stamp,
          type: 'event_msg',
          payload: { type: 'user_message', client_id: 'new', message: 'One new prompt' },
        },
      ],
    })
    const delta = await collectExternalActivity({
      adapter,
      settings,
      cwd: workspaces[0].root,
    })
    assert.equal(delta.messages, 1)
    assert.equal(delta.records < 8, true)
    const incrementalMs = performance.now() - incremental
    closeAllDatabases()
    t.diagnostic(
      `8000 messages: ${initialMs.toFixed(1)} ms. Four unchanged project scans: ${unchangedMs.toFixed(1)} ms. One-file append: ${incrementalMs.toFixed(1)} ms. SQLite: ${(statSync(database).size / 1048576).toFixed(2)} MiB.`,
    )
  } finally {
    process.env.AGENT_CENTER_DATABASE_PATH = original
  }
})
