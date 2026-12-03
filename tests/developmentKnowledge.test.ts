import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'

import { ingestActivity } from '../src/core/activity/activityStorage/activityStorage'
import { permanentlyDeleteActivityContext } from '../src/core/activity/activityQueue/activityQueue'
import {
  resolveActivityProject,
  type ActivityProject,
} from '../src/core/activity/projectActivity/projectActivity'
import { getDatabase } from '../src/core/database/databaseConnection/databaseConnection'
import {
  associateKnowledgeFeature,
  createKnowledgeContext,
  linkKnowledgeConversation,
  linkKnowledgeRevision,
} from '../src/core/knowledge/manageKnowledgeContext/manageKnowledgeContext'
import { readKnowledge } from '../src/core/knowledge/readKnowledge/readKnowledge'
import { readKnowledgeContext } from '../src/core/knowledge/readKnowledgeContext/readKnowledgeContext'
import { processKnowledge } from '../src/core/knowledge/processKnowledge/processKnowledge'
import { refreshKnowledge } from '../src/core/knowledge/refreshKnowledge/refreshKnowledge'
import {
  readKnowledgeSnapshot,
  writeKnowledgeSnapshot,
} from '../src/core/knowledge/writeKnowledgeSnapshot/writeKnowledgeSnapshot'
import { runCli } from '../src/cli/runCli/runCli'
import type { KnowledgeModel } from '../src/schemas/knowledge.schema'
import {
  baseFeatureInput,
  createTempRepository,
  FIXED_TIME,
  writeProjectConfig,
} from './helpers/fixtures'

function capture(props: {
  project: ActivityProject
  conversationId: string
  sourceId: string
  text: string
  featureId?: string
  historical?: boolean
  truncated?: boolean
  time?: string
}) {
  const id = props.conversationId + ':session'
  const source = props.historical ? 'codex-transcript' : 'standalone-conversation'
  return ingestActivity({
    project: props.project,
    origin: props.historical ? 'historical' : 'live',
    events: [],
    sessions: [
      {
        id,
        startedAt: FIXED_TIME,
        featureId: props.featureId,
        conversationId: props.conversationId,
        agentId: props.conversationId + ':agent',
        harness: props.historical ? 'codex' : 'dsh',
      },
    ],
    messages: [
      {
        featureId: props.featureId,
        conversationId: props.conversationId,
        source,
        sourceId: props.sourceId,
        messageId: props.sourceId,
        occurredAt: props.time ?? FIXED_TIME,
        role: 'user',
        text: props.text,
        sessionId: id,
      },
    ],
    coverage: [
      {
        conversationId: props.conversationId,
        featureId: props.featureId,
        observedStart: !props.historical,
        sourceStatus: props.truncated ? 'truncated' : 'available',
      },
    ],
  })
}

function fixtureModel(props: {
  title: string
  description: string
  operation?: 'extraction' | 'consolidation'
  cite?: number
}): {
  model: KnowledgeModel
  prompts: string[]
} {
  const prompts: string[] = []
  return {
    prompts,
    model: async (input) => {
      assert.equal(input.operation, props.operation ?? 'extraction')
      prompts.push(input.prompt)
      const entries = JSON.parse(input.prompt.split('\n').at(-1)!) as {
        id: string
        text: string
      }[]
      return {
        provider: 'controlled-fixture',
        model: 'synthetic',
        inputTokens: 250,
        outputTokens: 45,
        text: JSON.stringify({
          claims: [
            {
              type: input.operation === 'extraction' ? 'intent' : 'lesson',
              title: props.title,
              description: props.description,
              citations: [
                {
                  sourceId: entries[props.cite ?? 0]!.id,
                  quote: entries[props.cite ?? 0]!.text.slice(0, 125).trim(),
                },
              ],
              interpretation: input.operation === 'extraction' ? 'request' : 'inference',
              confidence: 'medium',
            },
          ],
        }),
      }
    },
  }
}

test('standalone knowledge processes only new source material, deduplicates, and purges transitive private inputs', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'knowledge-standalone-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { project } = await resolveActivityProject({ root })
  const { context } = await createKnowledgeContext({ project, title: 'Improve importer' })
  const target = { project, contextId: context.id }
  capture({
    project,
    conversationId: 'main',
    sourceId: '001',
    text: 'Make retries predictable. api_token=known_fixture_secret',
  })
  capture({
    project,
    conversationId: 'external:codex-two',
    sourceId: '002',
    text: 'Prior attempt was truncated.',
    historical: true,
    truncated: true,
  })
  linkKnowledgeConversation({ ...target, conversationId: 'main' })
  linkKnowledgeConversation({ ...target, conversationId: 'external:codex-two' })
  const { model, prompts } = fixtureModel({
    title: 'Reliable imports',
    description: 'Make retries predictable.',
  })
  const run = () =>
    processKnowledge({
      ...target,
      operation: 'extraction',
      authorizeModelUse: true,
      model,
    })
  await assert.rejects(
    processKnowledge({
      ...target,
      operation: 'extraction',
      authorizeModelUse: false,
      model,
    }),
    /authorization/,
  )
  const first = await run()
  assert.equal(first.processed, 2)
  assert.equal(first.status, 'complete')
  assert.equal(first.metrics?.inputTokens, 250)
  assert.doesNotMatch(prompts[0]!, /known_fixture_secret/)
  assert.match(prompts[0]!, /Prior attempt was truncated/)
  assert.equal((await run()).modelCalls, 0)
  capture({
    project,
    conversationId: 'main',
    sourceId: 'late',
    text: 'Add the same retry guarantee.',
    time: '2025-01-01T00:00:00Z',
  })
  assert.equal((await run()).processed, 1)
  assert.doesNotMatch(prompts[1]!, /Prior attempt was truncated|Make retries predictable/)
  const data = readKnowledgeContext(target)
  assert.equal(data.sessions.length, 2)
  assert.notEqual(data.sessions[0]?.agentId, data.sessions[1]?.agentId)
  assert.equal(
    data.conversations.find((item) => item.conversationId.startsWith('external:'))
      ?.completeness.sourceStatus,
    'truncated',
  )
  assert.equal(data.records.length, 1)
  assert.equal(data.records[0]?.provenance, 'explicit-request')
  assert.equal(data.records[0]?.sources.length, 2)
  assert.equal(
    readKnowledge({
      project,
      query: { search: 'Reliable imports', conversationId: 'main', type: 'intent' },
    }).records.length,
    1,
  )
  const consolidation = fixtureModel({
    title: 'Retries matter',
    description: 'Retain a stable retry invariant.',
    operation: 'consolidation',
  })
  const consolidate = () =>
    processKnowledge({
      ...target,
      operation: 'consolidation',
      authorizeModelUse: true,
      model: consolidation.model,
    })
  assert.equal((await consolidate()).changed, 1)
  assert.equal((await consolidate()).modelCalls, 0)
  assert.equal(
    readKnowledge({ project, query: { type: 'lesson' } }).records[0]?.provenance,
    'inferred',
  )
  const preview = await writeKnowledgeSnapshot(target)
  assert.match(preview.path, /^content\/context\//)
  assert.equal(
    (await writeKnowledgeSnapshot({ ...target, approvedDigest: preview.digest })).written,
    true,
  )
  const second = await createKnowledgeContext({ project, title: 'Secondary experiment' })
  assert.equal(
    linkKnowledgeConversation({
      project,
      contextId: second.context.id,
      conversationId: 'main',
    }).linked,
    true,
  )
  await permanentlyDeleteActivityContext({ root, conversationId: 'external:codex-two' })
  assert.equal(
    readKnowledge({ project, query: { search: 'Reliable imports' } }).records.length,
    0,
  )
  assert.equal(readKnowledge({ project, query: { type: 'lesson' } }).records.length, 0)
  assert.equal((await readKnowledgeSnapshot(target)).referencesDeletedSource, true)
  capture({
    project,
    conversationId: 'external:codex-two',
    sourceId: 'replay',
    text: 'Stale external data',
    historical: true,
  })
  assert.equal((await run()).modelCalls, 0)
  assert.throws(
    () => linkKnowledgeConversation({ ...target, conversationId: 'external:codex-two' }),
    /unavailable/,
  )
})

test('feature projection preserves superseded decisions, verified revisions, and archived repository scope', async (t) => {
  const first = {
    id: 'D-01',
    title: 'Keep legacy imports',
    context: 'Compatibility',
    decision: 'Keep the legacy format',
    rationale: 'Existing users',
    status: 'approved' as const,
  }
  const next = {
    id: 'D-02',
    title: 'Use versioned imports',
    context: 'Compatibility',
    decision: 'Version the new format',
    rationale: 'Prevent ambiguous parsing',
  }
  const fixture = await createTempRepository({
    feature: baseFeatureInput({ decisions: [first, next] }),
  })
  t.after(fixture.cleanup)
  await mkdir(join(fixture.root, 'plans'))
  await rename(join(fixture.root, 'features'), join(fixture.root, 'plans', 'work'))
  await writeProjectConfig({
    root: fixture.root,
    source: 'export default { features: { path: "plans/work" } }',
  })
  const featureDirectory = join(fixture.root, 'plans/work', fixture.featureId)
  const entry = join(featureDirectory, 'feature.ts')
  const stateFile = join(featureDirectory, '.agent-center/state.json')
  const authored = await readFile(entry, 'utf8')
  const superseded = authored.replace(
    '"status": "approved"',
    '"status": "superseded", "supersededBy": "D-02"',
  )
  await writeFile(entry, superseded)
  const revision = 'a'.repeat(40)
  const state = JSON.parse(await readFile(stateFile, 'utf8'))
  state.tasks['T-01'] = {
    status: 'verified',
    verifiedRevision: revision,
    verifiedAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    planVersion: fixture.planVersion,
  }
  state.archive = {
    archivedAt: FIXED_TIME,
    events: [{ at: FIXED_TIME, actor: 'Human', action: 'archived', reason: 'Merged' }],
  }
  const archivedState = JSON.stringify(state)
  await writeFile(stateFile, archivedState)
  const { project } = await resolveActivityProject({ root: fixture.root })
  const { context } = await createKnowledgeContext({
    project,
    featureId: fixture.featureId,
  })
  const target = { project, contextId: context.id }
  capture({
    project,
    featureId: fixture.featureId,
    conversationId: 'embedded',
    sourceId: 'feature-1',
    text: 'Feature discussion',
  })
  assert.ok((await refreshKnowledge(target)).projected > 5)
  assert.equal((await refreshKnowledge(target)).projected, 0)
  const data = readKnowledgeContext(target)
  assert.equal(data.conversations[0]?.conversationId, 'embedded')
  const decisions = data.records.filter((item) => item.type === 'decision')
  const historical = decisions.find((item) => item.status === 'superseded')
  assert.equal(historical?.provenance, 'approved')
  assert.equal(
    historical?.supersededBy,
    decisions.find((item) => item.title === next.title)?.id,
  )
  assert.equal(
    readKnowledge({ project, query: { revision } }).records[0]?.provenance,
    'verified',
  )
  const preview = await writeKnowledgeSnapshot(target)
  await assert.rejects(
    writeKnowledgeSnapshot({ ...target, approvedDigest: 'bad' }),
    /snapshot changed/,
  )
  const written = await writeKnowledgeSnapshot({
    ...target,
    approvedDigest: preview.digest,
  })
  assert.equal(
    written.path,
    `plans/work/${fixture.featureId}/content/context/feature-${fixture.featureId}.md`,
  )
  assert.equal(await readFile(stateFile, 'utf8'), archivedState)
  assert.equal(await readFile(entry, 'utf8'), superseded)
  assert.equal(
    (
      await readKnowledgeSnapshot({
        ...target,
        featureId: fixture.featureId,
        reindex: true,
      })
    ).digest,
    preview.digest,
  )
  const standalone = await createKnowledgeContext({
    project,
    title: 'Related experiment',
  })
  const additional = { project, contextId: standalone.context.id }
  await associateKnowledgeFeature({ ...additional, featureId: fixture.featureId })
  await refreshKnowledge(additional)
  await associateKnowledgeFeature({ ...additional, featureId: null })
  assert.equal(readKnowledgeContext(additional).ownershipHistory.length, 3)
  assert.equal(readKnowledgeContext(additional).records.length, 0)
  const result = await runCli({
    cwd: fixture.root,
    argv: [
      'knowledge',
      'search',
      '--revision',
      revision,
      '--json',
      '--root',
      fixture.root,
    ],
  })
  assert.equal(result.exitCode, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).records[0].provenance, 'verified')
})

test('ambiguous Git correlations stay suggestions; explicit project links project Git evidence', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'knowledge-git-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { project } = await resolveActivityProject({ root })
  const { context } = await createKnowledgeContext({
    project,
    title: 'Git investigation',
  })
  const target = { project, contextId: context.id }
  capture({
    project,
    conversationId: 'manual',
    sourceId: 'intro',
    text: 'Inspect the repository.',
  })
  linkKnowledgeConversation({ ...target, conversationId: 'manual' })
  const { database } = getDatabase({ repositoryRoot: root })
  const revision = 'b'.repeat(40)
  database
    .prepare(
      'INSERT INTO activity_git_commits VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      project.projectId,
      'repo',
      revision,
      FIXED_TIME,
      FIXED_TIME,
      'Tighten import retries',
      '',
      '[]',
      '[]',
      '[]',
      'implementation',
      1,
    )
  database
    .prepare('INSERT INTO activity_git_links VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)')
    .run(project.projectId, 'repo', revision, 'manual:session', 'suggested', '[]')
  assert.equal((await refreshKnowledge(target)).ambiguousGitRevisions, 1)
  assert.equal(readKnowledgeContext(target).ambiguousGit[0]?.revision, revision)
  assert.equal(readKnowledge({ project, query: { revision } }).records.length, 0)
  linkKnowledgeRevision({ ...target, revision })
  await refreshKnowledge(target)
  const result = readKnowledge({ project, query: { revision } }).records
  assert.equal(result[0]?.provenance, 'recorded')
  assert.equal(result[0]?.sources[0]?.association, 'user-confirmed')

  const observed = 'c'.repeat(40)
  database
    .prepare(
      'INSERT INTO activity_git_commits VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      project.projectId,
      'repo',
      observed,
      FIXED_TIME,
      FIXED_TIME,
      'Observe a second commit',
      '',
      '[]',
      '[]',
      '[]',
      'implementation',
      1,
    )
  database
    .prepare('INSERT INTO activity_git_links VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)')
    .run(project.projectId, 'repo', observed, 'manual:session', 'observed', '[]')
  await refreshKnowledge(target)
  const { model } = fixtureModel({
    title: 'Observed work',
    description: 'Two commits were considered.',
    operation: 'consolidation',
  })
  await processKnowledge({
    ...target,
    operation: 'consolidation',
    authorizeModelUse: true,
    model,
  })
  assert.equal(readKnowledge({ project, query: { type: 'lesson' } }).records.length, 1)
  database
    .prepare(
      `UPDATE activity_git_links SET decision = 'rejected' WHERE project_id = ? AND oid = ?`,
    )
    .run(project.projectId, observed)
  await refreshKnowledge(target)
  assert.equal(
    readKnowledge({ project, query: { revision: observed } }).records.length,
    0,
  )
  assert.equal(readKnowledge({ project, query: { type: 'lesson' } }).records.length, 0)

  const preview = await writeKnowledgeSnapshot(target)
  await symlink(tmpdir(), join(root, 'content'), 'dir')
  await assert.rejects(
    writeKnowledgeSnapshot({ ...target, approvedDigest: preview.digest }),
    /symbolic links/,
  )
})

test('failed and invalidated model jobs do not advance extraction checkpoints', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'knowledge-jobs-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { project } = await resolveActivityProject({ root })
  const { context } = await createKnowledgeContext({ project, title: 'Recovery' })
  const target = {
    project,
    contextId: context.id,
    operation: 'extraction' as const,
    authorizeModelUse: true,
  }
  capture({
    project,
    conversationId: 'job-source',
    sourceId: 'job-1',
    text: 'Improve retry recovery.',
  })
  linkKnowledgeConversation({ ...target, conversationId: 'job-source' })
  const fixture = fixtureModel({
    title: 'Stable retries',
    description: 'Recover the import.',
  })
  await assert.rejects(
    processKnowledge({
      ...target,
      model: async () => ({
        model: 'fixture',
        provider: 'fixture',
        text: JSON.stringify({
          claims: [
            {
              type: 'intent',
              title: 'Unsupported',
              description: 'Unknown citation',
              citations: [
                { sourceId: 'another-context', quote: 'Improve retry recovery.' },
              ],
              interpretation: 'request',
              confidence: 'medium',
            },
          ],
        }),
      }),
    }),
    /failed/,
  )
  assert.equal(readKnowledgeContext(target).jobs[0]?.status, 'failed')
  assert.equal((await processKnowledge({ ...target, model: fixture.model })).processed, 1)
  capture({
    project,
    conversationId: 'job-source',
    sourceId: 'job-2',
    text: 'Another recovery idea.',
  })
  const result = await processKnowledge({
    ...target,
    model: async (input) => {
      assert.equal(
        (await processKnowledge({ ...target, model: fixture.model })).status,
        'running',
      )
      await permanentlyDeleteActivityContext({ root, conversationId: 'job-source' })
      return fixture.model(input)
    },
  })
  assert.equal(result.status, 'invalidated')
  assert.equal(readKnowledgeContext(target).records.length, 0)
})

test('completed boundaries allow processing without taking a checkpoint on active turns', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'knowledge-boundary-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { project } = await resolveActivityProject({ root })
  const { context } = await createKnowledgeContext({ project, title: 'Completed work' })
  const subject = { project, contextId: context.id }
  capture({
    project,
    conversationId: 'turn',
    sourceId: 'request',
    text: 'Improve the data import.',
  })
  linkKnowledgeConversation({ ...subject, conversationId: 'turn' })
  const { model } = fixtureModel({
    title: 'Improve import',
    description: 'Improve the data import.',
  })
  const run = () =>
    processKnowledge({
      ...subject,
      operation: 'extraction',
      authorizeModelUse: true,
      completedOnly: true,
      model,
    })
  assert.equal((await run()).modelCalls, 0)
  ingestActivity({
    project,
    origin: 'live',
    events: [
      {
        version: 1,
        source: 'test-runtime',
        sourceId: 'turn-complete',
        type: 'turn_completed',
        occurredAt: FIXED_TIME,
        conversationId: 'turn',
        sessionId: 'turn:session',
      },
    ],
  })
  assert.equal((await run()).processed, 1)
})

test('measures bounded initial and incremental extraction and indexed retrieval with fixture output', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'knowledge-workload-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { project } = await resolveActivityProject({ root })
  const { context } = await createKnowledgeContext({ project, title: 'Workload' })
  const { database } = getDatabase({ repositoryRoot: root })
  const model = fixtureModel({
    title: 'Bounded workload',
    description: 'Use the same processing invariant.',
  }).model
  const run = () =>
    processKnowledge({
      project,
      contextId: context.id,
      operation: 'extraction',
      authorizeModelUse: true,
      model,
    })
  const add = (sourceId: string) =>
    capture({
      project,
      conversationId: 'workload',
      sourceId,
      text: `Request ${sourceId} to use the same processing invariant.`,
    })
  Array.from({ length: 120 }, (_, index) =>
    add('initial-' + String(index).padStart(3, '0')),
  )
  linkKnowledgeConversation({
    project,
    contextId: context.id,
    conversationId: 'workload',
  })
  const usedPages = () =>
    Number(database.prepare('PRAGMA page_count').get()?.page_count) -
    Number(database.prepare('PRAGMA freelist_count').get()?.freelist_count)
  const pagesBefore = usedPages()
  const began = performance.now()
  const initial = []
  for (let batch = 0; batch < 10; batch += 1) initial.push(await run())
  const initialMs = performance.now() - began
  const initialInputs = initial.reduce((sum, result) => sum + result.processed, 0)
  const initialCalls = initial.reduce((sum, result) => sum + result.modelCalls, 0)
  const bytes = initial.reduce(
    (sum, result) => sum + ('metrics' in result ? result.metrics.inputBytes : 0),
    0,
  )
  const storedBytes =
    (usedPages() - pagesBefore) *
    Number(database.prepare('PRAGMA page_size').get()?.page_size)
  const unchangedBegan = performance.now()
  const unchanged = await run()
  const unchangedMs = performance.now() - unchangedBegan
  add('follow-up')
  const incrementalBegan = performance.now()
  const incremental = await run()
  const incrementalMs = performance.now() - incrementalBegan
  const queryBegan = performance.now()
  const lengths = Array.from(
    { length: 100 },
    () =>
      readKnowledge({
        project,
        query: { contextId: context.id, search: 'bounded workload' },
      }).records.length,
  )
  const meanQueryMs = (performance.now() - queryBegan) / lengths.length
  assert.equal(initialInputs, 120)
  assert.equal(initialCalls, 3)
  assert.equal(incremental.processed, 1)
  assert.equal(unchanged.modelCalls, 0)
  assert.ok(lengths.every((length) => length === 1))
  t.diagnostic(
    JSON.stringify({
      initialInputs,
      initialCalls,
      initialMs: Number(initialMs.toFixed(2)),
      inputBytes: bytes,
      fixtureInputTokens: initialCalls * 250,
      fixtureOutputTokens: initialCalls * 45,
      incrementalInputs: incremental.processed,
      incrementalMs: Number(incrementalMs.toFixed(2)),
      unchangedCalls: unchanged.modelCalls,
      unchangedMs: Number(unchangedMs.toFixed(2)),
      storedBytes,
      meanQueryMs: Number(meanQueryMs.toFixed(2)),
    }),
  )
})
