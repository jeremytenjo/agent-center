import {
  contentGenerationPolicy,
  processAutomaticChangelog,
} from '../src/modules/content/core/content/contentGenerationPolicy/contentGenerationPolicy'
import {
  purgeActivityContext,
  writeActivityContext,
} from '../src/core/activity/conversationContext/conversationContext'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  activityKey,
  resolveActivityProject,
} from '../src/core/activity/projectActivity/projectActivity'
import { createAgentModel } from '../src/core/agents/agentModelSettings/agentModelSettings'
import { contentGenerationRequest } from '../src/modules/content/core/content/contentGenerationRequest/contentGenerationRequest'
import { contentDraftRecovery } from '../src/modules/content/core/content/contentDraftRecovery/contentDraftRecovery'
import {
  generateContentDraft,
  previewContentGeneration,
  saveContentGeneration,
} from '../src/modules/content/core/content/generateContentDraft/generateContentDraft'
import {
  discoverContentOpportunities,
  isSmallChangeTitle,
} from '../src/modules/content/core/content/discoverContentOpportunities/discoverContentOpportunities'
import {
  loadContent,
  mutateContent,
} from '../src/modules/content/core/content/contentIndex/contentIndex'
import { validateGeneratedClaims } from '../src/modules/content/core/content/validateGeneratedClaims/validateGeneratedClaims'
import { getDatabase } from '../src/core/database/databaseConnection/databaseConnection'
import { createKnowledgeContext } from '../src/core/knowledge/manageKnowledgeContext/manageKnowledgeContext'
import { writeKnowledgeRecord } from '../src/core/knowledge/writeKnowledgeRecord/writeKnowledgeRecord'
import { writingRequest } from '../src/modules/content/core/writing/writingRequest/writingRequest'
import {
  generationInput,
  type GenerationFact,
  type GenerationOutput,
} from '../src/schemas/contentGeneration.schema'
import type { TextModel } from '../src/schemas/textModel.schema'

async function fixture(props: { t: TestContext }) {
  const root = await mkdtemp(join(tmpdir(), 'editorial-generation-'))
  props.t.after(() => rm(root, { force: true, recursive: true }))
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  const { database } = getDatabase({ repositoryRoot: root })
  const { profile } = (await writingRequest({
    root,
    request: {
      operation: 'profile.create',
      scope: 'personal',
      input: { name: 'Fixture writer' },
    },
  })) as { profile: { id: string } }
  const { strategy } = (await writingRequest({
    root,
    request: {
      operation: 'strategy.create',
      input: { name: 'Technical article', format: 'article' },
    },
  })) as { strategy: { id: string } }
  await createAgentModel({
    root,
    input: {
      id: 'editorial-fixture',
      label: 'Editorial fixture',
      provider: 'anthropic',
      providerName: 'Anthropic',
      model: 'fixture',
      runtime: 'claude',
      auth: { type: 'cli' },
    },
  })
  const { context } = await createKnowledgeContext({
    project,
    title: 'Incremental cache',
  })
  const id = activityKey({ parts: [context.id, 'cache-discovery'] })
  const write = (description: string) =>
    writeKnowledgeRecord({
      database,
      projectId: project.projectId,
      contextId: context.id,
      id,
      type: 'discovery',
      title: 'Cache scans fewer rows',
      description,
      confidence: 'high',
      provenance: 'verified',
      status: 'active',
      processing: { operation: 'projection', version: 1 },
      sources: [
        { kind: 'verification', reference: 'review#fixture', completeness: 'recorded' },
      ],
    })
  write('The fixture scan took 20 ms.')
  const input = generationInput.parse({
    category: 'posts',
    sources: { contextIds: [context.id] },
    writing: { profileId: profile.id, strategyId: strategy.id, format: 'article' },
    modelId: 'editorial-fixture',
  })
  return { root, project, database, input, context, id, write }
}

test('opportunities are incremental and preserve dismissal when evidence changes', async (t) => {
  const { root, project, database, write } = await fixture({ t })
  assert.deepEqual(discoverContentOpportunities({ project }), { checked: 1, changed: 1 })
  assert.deepEqual(discoverContentOpportunities({ project }), { checked: 0, changed: 0 })
  const list = () =>
    contentGenerationRequest({
      root,
      request: { operation: 'opportunities' },
    }) as Promise<{
      opportunities: {
        id: string
        fingerprint: string
        status: string
        updatedAt: string
        brief: {
          title: string
          summary: string
          verification: string
          topicOnly: boolean
        }
      }[]
    }>
  const first = (await list()).opportunities[0]
  assert.ok(first)
  await contentGenerationRequest({
    root,
    request: { operation: 'opportunity.status', id: first.id, status: 'dismissed' },
  })
  assert.equal((await list()).opportunities[0]?.status, 'dismissed')
  assert.equal(first.brief.title, 'Cache scans fewer rows')
  assert.equal(first.brief.summary, 'The fixture scan took 20 ms.')
  assert.equal(first.brief.verification, 'recorded')
  assert.equal(first.brief.topicOnly, false)
  database
    .prepare(
      "UPDATE content_opportunities SET data = json_remove(data, '$.brief'), fingerprint = 'legacy' WHERE project_id = ? AND id = ?",
    )
    .run(project.projectId, first.id)
  const backfilled = (await list()).opportunities[0]
  assert.equal(backfilled.id, first.id)
  assert.equal(backfilled.status, 'dismissed')
  assert.equal(backfilled.updatedAt, first.updatedAt)
  assert.deepEqual(backfilled.brief, first.brief)
  write('A later fixture scan took 18 ms.')
  const changed = (await list()).opportunities[0]
  assert.equal(changed.id, first.id)
  assert.equal(changed.status, 'dismissed')
  assert.notEqual(changed.fingerprint, first.fingerprint)
})

test('validates numbers and factual versus editorial provenance independently', () => {
  const fact: GenerationFact = {
    id: 'timing',
    kind: 'knowledge',
    text: 'The fixture took 20 ms.',
    provenance: 'verified',
    completeness: 'recorded',
  }
  const citation = [{ source: fact.id, quote: '20 ms' }]
  const output: GenerationOutput = {
    title: 'Fixture check',
    titleCitations: [],
    media: [],
    editorialNotes: [],
    blocks: [
      { markdown: 'The fixture took 20 ms.', kind: 'factual', citations: citation },
      { markdown: 'The fixture took 20 seconds.', kind: 'factual', citations: citation },
      { markdown: 'The feature was released.', kind: 'factual', citations: citation },
      {
        markdown: 'The result may explain the improvement.',
        kind: 'inference',
        citations: citation,
      },
      {
        markdown: 'Every user saw faster results.',
        kind: 'factual',
        citations: citation,
      },
      {
        markdown: 'The proposal had not been approved.',
        kind: 'inference',
        citations: citation,
      },
    ],
  }
  assert.deepEqual(
    validateGeneratedClaims({ output, facts: [fact] }).claims.map(
      (claim) => claim.status,
    ),
    [
      'human-review',
      'supported',
      'contradictory',
      'unsupported',
      'inferred',
      'human-review',
      'inferred',
    ],
  )
})

test('deduplicates concurrent model work, saves a repository draft and detects stale recovery', async (t) => {
  const { project, input, id } = await fixture({ t })
  const { preview } = await previewContentGeneration({ project, input })
  const options = {
    project,
    input,
    authorizedKey: preview.authorizationKey,
    authorizeModelUse: true,
  } as const
  const output: GenerationOutput = {
    title: 'Cache scans fewer rows',
    titleCitations: ['knowledge:' + id],
    media: [],
    editorialNotes: [],
    blocks: [
      {
        markdown: 'The fixture scan took 20 ms.',
        kind: 'factual',
        citations: [{ source: 'knowledge:' + id, quote: '20 ms' }],
      },
    ],
  }
  let count = 0
  let started: () => void = () => {}
  let finish: () => void = () => {}
  const running = new Promise<void>((resolve) => {
    started = resolve
  })
  const release = new Promise<void>((resolve) => {
    finish = resolve
  })
  const model: TextModel = async () => {
    count++
    started()
    await release
    return { text: JSON.stringify(output), model: 'fixture', provider: 'fixture' }
  }
  await assert.rejects(
    generateContentDraft({ ...options, model, authorizedKey: 'different' }),
    /inputs changed/,
  )
  const pending = generateContentDraft({ ...options, model })
  await running
  await assert.rejects(generateContentDraft({ ...options, model }), /already running/)
  finish()
  const { draft } = await pending
  const duplicate = await generateContentDraft({ ...options, model })
  assert.equal(duplicate.draft.id, draft.id)
  assert.equal(duplicate.reused, true)
  assert.equal(count, 1)
  assert.equal(draft.validation.claims[1]?.status, 'supported')
  const saved = await saveContentGeneration({
    project,
    id: draft.id,
    title: draft.title,
    body: draft.body,
    applyToExisting: false,
  })
  const { entry } = await loadContent({ project, id: saved.contentId })
  assert.equal(entry.metadata.status, 'draft')
  assert.equal(entry.path.split('/').slice(0, 2).join('/'), 'content/posts')
  assert.equal(entry.metadata.generation?.id, draft.id)
  assert.equal(entry.metadata.writingProfileVersion, '1')
  assert.ok(entry.token)
  await contentDraftRecovery({
    project,
    request: {
      operation: 'recovery.save',
      id: saved.contentId,
      draft: {
        token: entry.token,
        body: 'Unsaved editorial edit',
        fields: {},
        listDrafts: {},
        releaseDrafts: {},
      },
    },
  })
  await mutateContent({
    project,
    request: {
      action: 'update',
      id: saved.contentId,
      expected: entry.token,
      body: 'New disk copy',
    },
  })
  const recovery = await contentDraftRecovery({
    project,
    request: { operation: 'recovery.load', id: saved.contentId },
  })
  assert.ok('recovered' in recovery && recovery.recovered?.conflict)
  assert.equal(recovery.recovered?.draft.body, 'Unsaved editorial edit')
})

test('invalidates running generation when a source record disappears', async (t) => {
  const { project, input, database, id, context } = await fixture({ t })
  writeKnowledgeRecord({
    database,
    projectId: project.projectId,
    contextId: context.id,
    id,
    type: 'discovery',
    title: 'Cache scans fewer rows',
    description: 'The fixture scan took 20 ms.',
    confidence: 'high',
    provenance: 'verified',
    status: 'active',
    processing: { operation: 'projection', version: 1 },
    sources: [
      {
        kind: 'message',
        reference: 'fixture#message',
        conversationId: 'deleted-fixture',
        completeness: 'recorded',
      },
    ],
  })
  const { preview } = await previewContentGeneration({ project, input })
  const result = generateContentDraft({
    project,
    input,
    authorizedKey: preview.authorizationKey,
    authorizeModelUse: true,
    model: async () => {
      purgeActivityContext({
        database,
        projectId: project.projectId,
        conversationId: 'deleted-fixture',
      })
      return {
        text: JSON.stringify({
          title: 'Generated',
          titleCitations: [],
          media: [],
          editorialNotes: [],
          blocks: [{ markdown: 'An output', kind: 'editorial', citations: [] }],
        }),
        model: 'fixture',
        provider: 'fixture',
      }
    },
  })
  await assert.rejects(result, /evidence|sources/i)
  assert.equal(
    database
      .prepare('SELECT state FROM content_generation_runs WHERE project_id = ?')
      .get(project.projectId)?.state,
    'invalidated',
  )
})

test('changelog refuses topic-only content and accepts verified feature revisions', async (t) => {
  const { root, project, input, database } = await fixture({ t })
  const { strategy } = (await writingRequest({
    root,
    request: {
      operation: 'strategy.create',
      input: { name: 'Changelog', format: 'release-note' },
    },
  })) as { strategy: { id: string } }
  const change = generationInput.parse({
    ...input,
    category: 'changelog',
    sources: { topic: 'An idea' },
    writing: { ...input.writing, strategyId: strategy.id, format: 'release-note' },
  })
  await assert.rejects(
    previewContentGeneration({ project, input: change }),
    /changelog needs/,
  )
  await mkdir(join(root, 'features', 'cache-work'), { recursive: true })
  await writeFile(join(root, 'features', 'cache-work', 'feature.ts'), '')
  const revision = 'a'.repeat(40)
  const sourceRef = 'features/cache-work/.agent-center/state.json#T-01'
  const occurredAt = new Date().toISOString()
  database
    .prepare('INSERT INTO activity_git_feature_evidence VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(
      project.projectId,
      'verified-fixture',
      'cache-work',
      'task-verified',
      occurredAt,
      revision,
      sourceRef,
      JSON.stringify({
        featureId: 'cache-work',
        kind: 'task-verified',
        occurredAt,
        sourceRef,
        oid: revision,
      }),
    )
  const selected = {
    ...change,
    sources: { ...change.sources, featureIds: ['cache-work'] },
  }
  const { preview } = await previewContentGeneration({ project, input: selected })
  assert.deepEqual(preview.evidence.release.verifiedRevisions, [revision])
  assert.ok(
    preview.evidence.limitations.includes('No public release evidence was supplied.'),
  )
  assert.equal(preview.evidence.featureId, 'cache-work')
})

test('explicit Git ranges include implementation and omit content-only changes', async (t) => {
  const { root, project, input } = await fixture({ t })
  const commit = (message: string) => {
    execFileSync('git', ['-C', root, 'add', '.'])
    execFileSync('git', [
      '-C',
      root,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-qm',
      message,
    ])
    return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim()
  }
  await writeFile(join(root, 'readme.md'), 'Fixture')
  const baseline = commit('Initialize fixture')
  await writeFile(join(root, 'cache.ts'), 'export const batch = 5\n')
  const implementation = commit('Expose cache batch size')
  await mkdir(join(root, 'content/posts/edit'), { recursive: true })
  await writeFile(join(root, 'content/posts/edit/index.md'), 'Draft')
  const editorial = commit('Edit draft')
  const selected = generationInput.parse({
    ...input,
    sources: { range: { from: baseline, to: editorial } },
  })
  const { preview } = await previewContentGeneration({ project, input: selected })
  assert.ok(preview.evidence.facts.some((fact) => fact.id === 'git:' + implementation))
  assert.ok(!preview.evidence.facts.some((fact) => fact.id === 'git:' + editorial))
  assert.equal(preview.evidence.featureId, undefined)
})

test('Git discovery filters routine changes and preserves an evidence-backed project theme', async (t) => {
  const { root, project, database } = await fixture({ t })
  const add = (subject: string, oid: string, classification: string, paths: string[]) => {
    const now = new Date().toISOString()
    database
      .prepare(
        'INSERT INTO activity_git_commits VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        project.projectId,
        'fixture',
        oid,
        now,
        now,
        subject,
        subject,
        '[]',
        JSON.stringify(paths),
        '[]',
        classification,
        1,
      )
  }
  add('Routine change', 'a'.repeat(40), 'implementation', ['src/file.ts'])
  add('Add latency benchmark', 'b'.repeat(40), 'content', [
    'content/posts/bench/index.md',
  ])
  add('Reproduce cache race condition', 'c'.repeat(40), 'implementation', [
    'src/cache.ts',
    'tests/cache.test.ts',
  ])
  const result = (await contentGenerationRequest({
    root,
    request: { operation: 'opportunities' },
  })) as {
    opportunities: {
      id: string
      contextKey: string
      title: string
      revisions?: string[]
    }[]
  }
  const themes = result.opportunities.filter((item) => item.contextKey.startsWith('git:'))
  assert.equal(themes.length, 1)
  assert.equal(themes[0]?.title, 'Reproduce cache race condition')
  const revision = 'c'.repeat(40)
  assert.deepEqual(themes[0]?.revisions, [revision])
  const report = (await contentGenerationRequest({
    root,
    request: { operation: 'opportunity.evidence', id: themes[0]?.id },
  })) as { factSources: { id: string; record?: { title: string; body: string } }[] }
  const source = report.factSources.find((fact) => fact.id === 'git:' + revision)
  assert.equal(source?.record?.title, 'Git revision')
  assert.equal(source.record.body, revision + '\n\nReproduce cache race condition')
})

test('approved automatic changelog policy prepares one private draft per merge revision', async (t) => {
  const { root, project, input, database } = await fixture({ t })
  const { strategy } = (await writingRequest({
    root,
    request: {
      operation: 'strategy.create',
      input: { name: 'Automatic notes fixture', format: 'release-note' },
    },
  })) as { strategy: { id: string } }
  const executable = join(root, 'fixture-claude')
  await writeFile(
    executable,
    `#!/usr/bin/env node
if (process.argv[2] === 'auth') console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' }))
else {
  process.stdin.resume()
  process.stdin.on('end', () => console.log(JSON.stringify({
    result: JSON.stringify({
      title: 'Customer changelog fixture', titleCitations: [], media: [], editorialNotes: [],
      blocks: [{ markdown: 'Review the local implementation change.', kind: 'editorial', citations: [] }],
    }),
  })))
}
`,
  )
  await chmod(executable, 0o700)
  const original = process.env.AC_CLAUDE_COMMAND
  process.env.AC_CLAUDE_COMMAND = executable
  t.after(() => {
    if (original === undefined) delete process.env.AC_CLAUDE_COMMAND
    else process.env.AC_CLAUDE_COMMAND = original
  })
  await createAgentModel({
    root,
    input: {
      id: 'auto-fixture',
      label: 'Auto fixture',
      provider: 'anthropic',
      providerName: 'Claude',
      runtime: 'claude',
      auth: { type: 'cli' },
      model: 'fixture',
      command: executable,
    },
  })
  assert.equal((await processAutomaticChangelog({ project })).processed, false)
  contentGenerationPolicy({
    project,
    policy: {
      mode: 'prepare',
      authorizeModelUse: true,
      consolidate: false,
      modelId: 'auto-fixture',
      modelName: 'fixture',
      provider: 'anthropic',
      mechanism: 'authenticated-cli',
      account: 'machine',
      writing: {
        ...input.writing,
        strategyId: strategy.id,
        strategyVersion: 1,
        profileVersion: 1,
        format: 'release-note',
      },
    },
  })
  const revision = 'd'.repeat(40)
  const time = new Date().toISOString()
  const sourceRef = '.agent-center/merge-reviews.json#merge-fixture'
  database
    .prepare(
      'INSERT INTO activity_git_commits VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      project.projectId,
      'fixture',
      revision,
      time,
      time,
      'Improve cache behavior',
      'Improve cache behavior',
      '[]',
      '["cache.ts"]',
      '[]',
      'implementation',
      1,
    )
  database
    .prepare('INSERT INTO activity_git_feature_evidence VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(
      project.projectId,
      'merge-fixture',
      'cache-work',
      'merged',
      time,
      revision,
      sourceRef,
      JSON.stringify({
        sourceRef,
        kind: 'merged',
        featureId: 'cache-work',
        occurredAt: time,
        oid: revision,
        approvalRef: sourceRef + '#approval',
      }),
    )
  assert.equal((await processAutomaticChangelog({ project })).processed, true)
  assert.equal((await processAutomaticChangelog({ project })).processed, false)
  assert.equal(
    database
      .prepare(
        "SELECT count(*) AS count FROM content_generation_runs WHERE project_id = ? AND state = 'draft'",
      )
      .get(project.projectId)?.count,
    1,
  )
  assert.equal(
    database
      .prepare('SELECT count(*) AS count FROM content_entries WHERE project_id = ?')
      .get(project.projectId)?.count,
    0,
  )
})

test('small-change titles are filtered while substantive work is kept', () => {
  for (const title of [
    'Make the button color blue',
    'Increase the font size of the header',
    'make sure the macos icon is the same size as the rest',
    'i hate the focus tab style here, remove the border',
    'Fix typo in README',
    'Project setup',
    'continue',
  ])
    assert.equal(isSmallChangeTitle({ title }), true, title)
  for (const title of [
    'Add offline support to the sync pipeline',
    'Redesign the theme system with semantic tokens',
    'Investigate the deadlock in the job queue',
    "Let's improve the Content Studio tab content UI because it's very ugly",
  ])
    assert.equal(isSmallChangeTitle({ title }), false, title)
})

test('recent agent conversations become opportunities from their titles', async (t) => {
  const { root, project, database } = await fixture({ t })
  const at = (daysAgo: number, minute: number) =>
    new Date(Date.now() - daysAgo * 86_400_000 + minute * 60_000).toISOString()
  const conversation = (props: {
    id: string
    source: string
    title?: string
    texts: string[]
    daysAgo?: number
  }) =>
    writeActivityContext({
      database,
      projectId: project.projectId,
      origin: 'live',
      messages: props.texts.map((text, index) => ({
        conversationId: props.id,
        source: props.source,
        sourceId: props.id + ':' + index,
        messageId: String(index),
        occurredAt: at(props.daysAgo ?? 1, index),
        ordinal: index,
        role: index % 2 ? 'agent' : 'user',
        text,
      })),
      coverage: [
        {
          conversationId: props.id,
          sourceStatus: 'available',
          ...(props.title ? { title: props.title } : {}),
        },
      ],
    })
  conversation({
    id: 'titled-chat',
    source: 'standalone-conversation',
    title: 'Build incremental knowledge sync',
    texts: ['Please start with the queue.', 'The queue is in place.'],
  })
  conversation({
    id: 'external:claude-feature',
    source: 'external:claude-code',
    texts: [
      '<command-name>/clear</command-name>',
      'Cleared.',
      'Add offline support to the sync pipeline\nKeep writes durable.',
      'Offline writes now queue locally.',
    ],
  })
  conversation({
    id: 'external:codex-colour',
    source: 'external:codex',
    texts: ['Make the button color blue', 'Done.'],
  })
  conversation({
    id: 'external:deepseek-old',
    source: 'external:deepseek-harness',
    texts: ['Implement the export pipeline', 'Implemented.'],
    daysAgo: 45,
  })
  conversation({
    id: 'unanswered',
    source: 'standalone-conversation',
    title: 'Implement a search index',
    texts: ['Implement a search index'],
  })
  const list = async () =>
    (
      (await contentGenerationRequest({
        root,
        request: { operation: 'opportunities' },
      })) as {
        opportunities: {
          id: string
          title: string
          reasons: string[]
          conversation?: { id: string }
        }[]
      }
    ).opportunities.filter((item) => item.conversation)
  const found = await list()
  assert.deepEqual(found.map((item) => item.title).sort(), [
    'Add offline support to the sync pipeline',
    'Build incremental knowledge sync',
  ])
  assert.deepEqual(
    found.find((item) => item.conversation?.id === 'titled-chat')?.reasons,
    ['Agent Center chat with 2 messages'],
  )
  const claude = found.find(
    (item) => item.conversation?.id === 'external:claude-feature',
  )!
  assert.deepEqual(claude.reasons, ['Claude Code session with 4 messages'])
  const report = (await contentGenerationRequest({
    root,
    request: { operation: 'opportunity.evidence', id: claude.id },
  })) as { facts: GenerationFact[] }
  assert.ok(
    report.facts.some((fact) => fact.text.includes('Offline writes now queue locally.')),
  )
  const tracked = (await contentGenerationRequest({
    root,
    request: { operation: 'conversations' },
  })) as {
    conversations: {
      conversationId: string
      title?: string
      sourceLabel: string
      outcome: string
      opportunity?: { id: string }
    }[]
  }
  assert.deepEqual(
    Object.fromEntries(
      tracked.conversations.map((item) => [item.conversationId, item.outcome]),
    ),
    {
      'titled-chat': 'opportunity',
      'external:claude-feature': 'opportunity',
      'external:codex-colour': 'small-change',
      'external:deepseek-old': 'stale',
      unanswered: 'no-reply',
    },
  )
  assert.equal(
    tracked.conversations.find(
      (item) => item.conversationId === 'external:claude-feature',
    )?.opportunity?.id,
    claude.id,
  )
  assert.equal(
    tracked.conversations.find((item) => item.conversationId === 'external:deepseek-old')
      ?.sourceLabel,
    'DeepSeek session',
  )
  const brief = (await contentGenerationRequest({
    root,
    request: {
      operation: 'conversation.brief',
      conversationId: 'external:claude-feature',
    },
  })) as { title: string; sourceLabel: string; messages: number; markdown: string }
  assert.equal(brief.title, 'Add offline support to the sync pipeline')
  assert.equal(brief.sourceLabel, 'Claude Code session')
  assert.equal(brief.messages, 4)
  assert.match(brief.markdown, /^# Add offline support to the sync pipeline/)
  assert.match(brief.markdown, /### Agent · [^\n]+\n\nOffline writes now queue locally\./)
  purgeActivityContext({
    database,
    projectId: project.projectId,
    conversationId: 'external:claude-feature',
  })
  assert.deepEqual(
    (await list()).map((item) => item.title),
    ['Build incremental knowledge sync'],
  )
})
