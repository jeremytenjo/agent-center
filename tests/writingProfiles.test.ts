import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { runCli } from '../src/cli/runCli/runCli'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { contentRequest } from '../src/modules/content/core/content/contentRequest/contentRequest'
import { backupDatabase } from '../src/core/database/backupDatabase/backupDatabase'
import {
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import type { resolveWritingContext } from '../src/modules/content/core/writing/writingContext/writingContext'
import type { readFeedback } from '../src/modules/content/core/writing/writingEditorial/writingEditorial'
import type { readExample } from '../src/modules/content/core/writing/writingExamples/writingExamples'
import type {
  Profile,
  ProfileVersion,
} from '../src/modules/content/core/writing/writingProfiles/writingProfiles'
import type { readStrategy } from '../src/modules/content/core/writing/writingStrategies/writingStrategies'
import { writingRequest } from '../src/modules/content/core/writing/writingRequest/writingRequest'
import type { WritingPortable } from '../src/schemas/writing.schema'

async function fixture(props: { t: TestContext }) {
  const directory = await mkdtemp(join(tmpdir(), 'ac-writing-'))
  props.t.after(() => rm(directory, { recursive: true, force: true }))
  const roots = [join(directory, 'first'), join(directory, 'second')]
  await Promise.all(
    roots.map(async (root) => {
      await mkdir(root)
      execFileSync('git', ['init', '-q', root])
    }),
  )
  const root = roots[0]!
  const other = roots[1]!
  const project = (await resolveActivityProject({ root })).project
  const otherProject = (await resolveActivityProject({ root: other })).project
  const call = async <Result>(request: Record<string, unknown>, from = root) =>
    (await writingRequest({ root: from, request })) as Result
  const create = (name: string, scope = 'personal', extra = {}) =>
    call<{ profile: Profile }>({
      operation: 'profile.create',
      scope,
      input: { name, ...extra },
    })
  const current = (id: string, version?: number, from?: string) =>
    call<{ profile: Profile; version: ProfileVersion }>(
      { operation: 'profile.get', id, version },
      from,
    )
  const context = (profileId: string, extra = {}, from?: string) =>
    call<ReturnType<typeof resolveWritingContext>>(
      {
        operation: 'context.resolve',
        input: { profileId, strategyId: 'x-short', format: 'social-post', ...extra },
      },
      from,
    )
  return { directory, root, other, project, otherProject, call, create, current, context }
}

test('personal defaults and versions are installation-wide, while brands are project-scoped', async (t) => {
  const { call, create, current, context, other } = await fixture({ t })
  const { profile: personal } = await create('Writer')
  const { profile: replacement } = await create('Another writer')
  const { profile: brand } = await create('Product', 'project-brand')
  await call({ operation: 'profile.default', id: personal.id })
  const { profiles } = await call<{ profiles: Profile[] }>(
    { operation: 'profile.list' },
    other,
  )
  assert.ok(profiles.some((profile) => profile.id === personal.id && profile.isDefault))
  assert.ok(!profiles.some((profile) => profile.id === brand.id))
  await assert.rejects(current(brand.id, undefined, other), /unavailable/)
  await assert.rejects(
    call({ operation: 'profile.default', id: brand.id }),
    /active personal/,
  )
  await call({ operation: 'profile.default', id: replacement.id }, other)
  assert.equal((await current(personal.id)).profile.isDefault, false)
  assert.equal((await context(personal.id, {}, other)).context.profile.id, personal.id)
  assert.equal((await context(personal.id)).context.profile.id, personal.id)
  const update = {
    operation: 'profile.update',
    id: personal.id,
    expectedVersion: 1,
    input: {
      name: 'Renamed writer',
      instructions: { voice: { directness: 'Open with the observation.' } },
    },
  }
  await call(update)
  await assert.rejects(call(update), /Reload/)
  assert.equal((await current(personal.id, 1)).version.config.name, 'Writer')
  assert.equal((await current(personal.id)).version.config.name, 'Renamed writer')
  await call({ operation: 'profile.derive', id: personal.id, version: 1 })
  assert.deepEqual((await current(personal.id)).version.config.instructions.voice, {})
  await call({ operation: 'profile.archive', id: personal.id })
  await assert.rejects(context(personal.id), /Restore/)
  assert.equal(
    (await context(personal.id, { profileVersion: 2 })).context.voice.directness,
    'Open with the observation.',
  )
  await call({ operation: 'profile.restore', id: personal.id })
  assert.equal((await current(personal.id)).profile.archived, false)
  await assert.rejects(call({ operation: 'profile.delete', id: personal.id }), /confirm/)
})

test('curated examples retain distinct attribution, revision history and current project restrictions', async (t) => {
  const { call, create, context, project, other } = await fixture({ t })
  const { profile } = await create('Writer')
  const profileId = profile.id
  const input = {
    text: 'é🙂 A technically specific opening.',
    title: 'An excerpt',
    format: 'technical-article',
    platform: 'Blog',
    originalAuthor: 'An author',
    sourceUrl: 'https://example.com/article',
    classification: 'external-inspiration',
    audience: ['maintainers'],
    tags: ['systems'],
    likes: ['opening'],
    dislikes: ['closing'],
    notes: 'Use the problem setup only.',
  }
  const { exampleId, version } = await call<{ exampleId: string; version: number }>({
    operation: 'example.create',
    profileId,
    input,
  })
  const get = (from?: string) =>
    call<ReturnType<typeof readExample>>(
      {
        operation: 'example.get',
        profileId,
        id: exampleId,
        version,
      },
      from,
    )
  assert.equal((await get()).example.classification, 'external-inspiration')
  assert.equal((await get()).example.originalAuthor, 'An author')
  assert.equal((await context(profileId)).context.examples.length, 0)
  const selection = { qualities: ['OPENING'], maxExamples: 1, maxReferenceBytes: 5 }
  const bounded = (await context(profileId, selection)).context
  assert.equal(bounded.examples[0]?.text, 'é')
  assert.equal(bounded.examples[0]?.truncated, true)
  assert.equal(bounded.referenceBytes, 2)
  assert.equal(bounded.sources.examples[0]?.url, input.sourceUrl)
  assert.deepEqual((await context(profileId, selection)).context, bounded)
  await call({
    operation: 'example.update',
    profileId,
    id: exampleId,
    input: { ...input, title: 'A better label', allowedProjectIds: [project.projectId] },
  })
  assert.equal((await get()).example.title, 'An excerpt')
  const historicalExport = await call<{ profile: WritingPortable }>({
    operation: 'profile.export',
    id: profileId,
    version,
    exampleIds: [exampleId],
  })
  assert.deepEqual(historicalExport.profile.examples[0]?.allowedProjectIds, [
    project.projectId,
  ])

  await assert.rejects(get(other), /unavailable/)
  assert.deepEqual(
    (await context(profileId, { ...selection, profileVersion: version }, other)).context
      .examples,
    [],
  )
  const { database } = getDatabase({})
  assert.equal(
    database
      .prepare('SELECT count(*) AS n FROM writing_example_text WHERE example_id = ?')
      .get(exampleId)?.n,
    1,
  )
  const result = await call<{ deletion: { retainedCopies: string[] } }>({
    operation: 'example.delete',
    profileId,
    id: exampleId,
    confirm: true,
  })
  assert.ok(result.deletion.retainedCopies.includes('database backups'))
  await assert.rejects(get(), /unavailable/)
  assert.deepEqual(
    (await context(profileId, { ...selection, profileVersion: version })).context
      .examples,
    [],
  )
  assert.equal(
    database
      .prepare('SELECT count(*) AS n FROM writing_example_text WHERE example_id = ?')
      .get(exampleId)?.n,
    0,
  )
})

test('editorial feedback is private and only explicit review promotes a suggestion', async (t) => {
  const { call, create, context, root, other } = await fixture({ t })
  const { profile } = await create('Feedback writer')
  const created = await contentRequest({
    root,
    request: {
      operation: 'mutate',
      mutation: {
        action: 'create',
        category: 'posts',
        fields: { title: 'Post', type: 'social-post' },
      },
    },
  })
  assert.ok('entry' in created && created.entry)
  const contentId = created.entry.id
  const mandatory = {
    intent: 'mandatory',
    rule: {
      instruction: 'Give the opening room to explain the problem.',
      position: {
        dimension: 'conciseness',
        stance: 'avoid',
        choice: 'brief',
      },
    },
    formats: ['social-post'],
  }
  const flexible = {
    intent: 'flexible',
    rule: { instruction: 'Use a numbered list for procedural steps.' },
  }
  const initial = await call<ReturnType<typeof readFeedback>>({
    operation: 'feedback.record',
    input: {
      contentId,
      profileId: profile.id,
      profileVersion: 1,
      strategyId: 'x-short',
      strategyVersion: 1,
      generated: { text: 'A generated draft.' },
      edited: { reference: 'editor-record-1' },
      kind: 'mixed',
      feedback: 'Corrected a claim and expanded the opening.',
      suggestions: [mandatory, flexible],
    },
  })
  const feedbackId = initial.feedback.id
  assert.equal(initial.feedback.kind, 'mixed')
  assert.equal((await context(profile.id)).context.preferences.length, 0)
  await assert.rejects(
    call({ operation: 'feedback.get', id: feedbackId }, other),
    /unavailable/,
  )
  const approveId = initial.feedback.suggestions.find(
    (item) => item.config.intent === 'mandatory',
  )!.id
  const rejectId = initial.feedback.suggestions.find(
    (item) => item.config.intent === 'flexible',
  )!.id
  const review = (id: string, decision: string) =>
    call<ReturnType<typeof readFeedback>>({
      operation: 'suggestion.review',
      id,
      feedbackId,
      decision,
      confirm: true,
    })
  const approved = await review(approveId, 'approved')
  const rejected = await review(rejectId, 'rejected')
  assert.equal(
    rejected.feedback.suggestions.find((item) => item.id === rejectId)?.status,
    'rejected',
  )
  const preferenceId = String(
    approved.feedback.suggestions.find((item) => item.id === approveId)?.preferenceId,
  )
  const effective = (await context(profile.id)).context
  assert.equal(effective.preferences[0]?.intent, 'mandatory')
  assert.equal(effective.conflicts[0]?.kind, 'restriction')
  assert.equal(effective.strategy.recommendations.length, 0)
  assert.equal(
    (await context(profile.id, { profileVersion: 1 })).context.preferences.length,
    0,
  )
  assert.equal(
    (
      await context(profile.id, {
        strategyId: 'technical-blog',
        format: 'technical-article',
      })
    ).context.preferences.length,
    0,
  )
  await assert.rejects(review(approveId, 'rejected'), /already been reviewed/)
  const { preference } = await call<{ preference: { id: string } }>({
    operation: 'preference.create',
    scope: 'personal',
    input: flexible,
  })
  await call({
    operation: 'preference.assign',
    profileId: profile.id,
    id: preference.id,
    assigned: true,
  })
  await call({
    operation: 'preference.update',
    id: preferenceId,
    input: { ...mandatory, enabled: false },
  })
  assert.equal((await context(profile.id)).context.preferences[0]?.intent, 'flexible')
  assert.equal((await context(profile.id)).context.restrictions.length, 0)
  await call({ operation: 'preference.archive', id: preference.id })
  assert.equal((await context(profile.id)).context.preferences.length, 0)
  await call({ operation: 'preference.restore', id: preference.id })
  assert.equal((await context(profile.id)).context.preferences.length, 1)
  await call({ operation: 'feedback.delete', id: feedbackId, confirm: true })
  await assert.rejects(call({ operation: 'feedback.get', id: feedbackId }), /unavailable/)
  assert.equal(
    getDatabase({})
      .database.prepare(
        'SELECT count(*) AS n FROM writing_suggestions WHERE feedback_id = ?',
      )
      .get(feedbackId)?.n,
    0,
  )
})

test('strategies version independently and repository content retains unresolved references', async (t) => {
  const { call, create, context, root, other } = await fixture({ t })
  const { profile } = await create('Independent voice')
  const { strategies } = await call<{ strategies: unknown[] }>({
    operation: 'strategy.list',
  })
  // Eight strategies are seeded; the changelog strategy is archived.
  assert.ok(strategies.length >= 7)
  const input = {
    name: 'Release narrative',
    format: 'announcement',
    objective: 'Explain availability',
  }
  const { strategy } = await call<ReturnType<typeof readStrategy>>({
    operation: 'strategy.create',
    input,
  })
  await call({
    operation: 'strategy.update',
    id: strategy.id,
    input: { ...input, objective: 'Explain verified changes' },
  })
  const effective = await context(
    profile.id,
    { strategyId: strategy.id, strategyVersion: 1, format: 'announcement' },
    other,
  )
  assert.equal(effective.context.strategy.objective, input.objective)
  assert.equal(effective.context.profile.version, 1)
  const metadata = {
    title: 'Release',
    type: 'announcement',
    writingProfile: profile.id,
    writingProfileVersion: '1',
    contentStrategy: strategy.id,
    contentStrategyVersion: '2',
  }
  const save = await contentRequest({
    root,
    request: {
      operation: 'mutate',
      mutation: {
        action: 'create',
        category: 'posts',
        fields: metadata,
        body: '\nHistorical draft.\n',
      },
    },
  })
  assert.ok('entry' in save && save.entry)
  assert.equal(save.entry.metadata.contentStrategyVersion, '2')
  assert.equal(save.entry.diagnostics.length, 0)
  await call({ operation: 'profile.delete', id: profile.id, confirm: true })
  const loaded = await contentRequest({
    root,
    request: { operation: 'load', id: save.entry.id },
  })
  assert.ok('entry' in loaded && loaded.entry)
  assert.match(loaded.entry.body, /Historical draft/)
  assert.ok(
    loaded.entry.diagnostics.some((item) =>
      /referenced writing profile is unavailable/.test(item.message),
    ),
  )
  const catalog = await contentRequest({ root, request: { operation: 'list' } })
  assert.ok('entries' in catalog)
  assert.ok(
    catalog.entries[0]?.diagnostics.some((item) =>
      /referenced writing profile is unavailable/.test(item.message),
    ),
  )
})

test('brand guidelines follow external edits and keep historical snapshots', async (t) => {
  const { call, create, current, context, root } = await fixture({ t })
  await mkdir(join(root, 'content'))
  const file = join(root, 'content', 'brand-guidelines.md')
  const document = (directness: string) =>
    `---\nschemaVersion: 1\ninstructions:\n  voice:\n    directness: ${directness}\n---\n\n# Brand guidelines\n`
  await writeFile(file, document('Start with a result.'))
  const { profile } = await create('Portable brand', 'project-brand', {
    useBrandGuidelines: true,
  })
  assert.equal(
    (await context(profile.id)).context.voice.directness,
    'Start with a result.',
  )
  await writeFile(file, document('Start with a question.'))
  const { version } = await current(profile.id)
  assert.equal(version.version, 2)
  assert.equal(version.config.instructions.voice.directness, 'Start with a question.')
  assert.equal((await current(profile.id)).version.version, 2)
  assert.equal(
    (await current(profile.id, 1)).version.config.instructions.voice.directness,
    'Start with a result.',
  )
  await assert.rejects(
    call({ operation: 'profile.derive', id: profile.id, version: 1 }),
    /must match/,
  )
  await rm(file)
  await assert.rejects(current(profile.id), /requires content\/brand-guidelines/)
  assert.ok((await current(profile.id, 2)).version.brandDigest)
})

test('portable import is atomic and deleted example identities track prior exports', async (t) => {
  const { directory, root, call, create, current } = await fixture({ t })
  const { profile } = await create('Portable')
  const { exampleId } = await call<{ exampleId: string }>({
    operation: 'example.create',
    profileId: profile.id,
    input: {
      title: 'Private',
      text: 'A private example.',
      classification: 'user-authored',
      format: 'social-post',
    },
  })
  const exported = await call<{ profile: WritingPortable }>({
    operation: 'profile.export',
    id: profile.id,
    exampleIds: [exampleId],
  })
  assert.equal(
    (
      await call<{ profile: WritingPortable }>({
        operation: 'profile.export',
        id: profile.id,
      })
    ).profile.examples.length,
    0,
  )
  assert.equal(exported.profile.examples[0]?.id, exampleId)
  const input = {
    ...exported.profile,
    profile: { ...exported.profile.profile, id: 'portable-import' },
  }
  await assert.rejects(call({ operation: 'profile.import', input }), /already used/)
  await assert.rejects(current('portable-import'), /unavailable/)
  const valid = {
    ...input,
    preferences: [
      { intent: 'flexible', rule: { instruction: 'Prefer a compact opening.' } },
    ],
    examples: exported.profile.examples.map((example) => ({
      ...example,
      id: 'portable-example',
    })),
  }
  const brand = {
    ...valid,
    profile: { ...valid.profile, scope: 'project-brand' },
    examples: valid.examples.map((example) => ({ ...example, allowedProjectIds: [] })),
  }
  await assert.rejects(
    call({ operation: 'profile.import', input: brand }),
    /inherit their project scope/,
  )
  await assert.rejects(current('portable-import'), /unavailable/)
  const exportFile = join(directory, 'export.json')
  await writeFile(exportFile, JSON.stringify({ profile: valid, sourceVersion: 2 }))
  const importedViaCli = await runCli({
    cwd: root,
    argv: ['writing', 'profile.import', '--data-file', exportFile, '--json'],
  })
  assert.equal(importedViaCli.exitCode, 0, importedViaCli.stdout)
  const imported = await current('portable-import')
  assert.equal(imported.version.preferences.length, 1)
  assert.equal(
    (
      await call<ReturnType<typeof readExample>>({
        operation: 'example.get',
        profileId: 'portable-import',
        id: 'portable-example',
      })
    ).example.text,
    'A private example.',
  )
  const { database } = getDatabase({})
  const destination = join(directory, 'backup.sqlite')
  const { backup } = await backupDatabase({ database, destination })
  const recovered = getDatabase({ databasePath: backup.path }).database
  assert.equal(
    recovered
      .prepare('SELECT body FROM writing_example_text WHERE example_id = ?')
      .get('portable-example')?.body,
    'A private example.',
  )
  closeDatabase({ databasePath: backup.path })
  await call({ operation: 'profile.delete', id: profile.id, confirm: true })
  assert.equal(
    database
      .prepare('SELECT count(*) AS n FROM writing_example_text WHERE example_id = ?')
      .get(exampleId)?.n,
    0,
  )
  await assert.rejects(
    call({ operation: 'profile.import', input }),
    /permanently deleted/,
  )
})

test('CLI imports explicitly selected UTF-8 Markdown and text with provider calls disabled', async (t) => {
  const { directory, root, other, create, context } = await fixture({ t })
  const { profile } = await create('Local writer')
  const marker = join(directory, 'provider-launched')
  const command = join(directory, 'model')
  await writeFile(command, `#!/bin/sh\ntouch "${marker}"\nexit 1\n`)
  await chmod(command, 0o700)
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected network call')
  })
  const oldCommand = process.env.AC_CODEX_COMMAND
  const oldClaude = process.env.AC_CLAUDE_COMMAND
  process.env.AC_CODEX_COMMAND = command
  process.env.AC_CLAUDE_COMMAND = command
  t.after(() => {
    if (oldCommand === undefined) delete process.env.AC_CODEX_COMMAND
    else process.env.AC_CODEX_COMMAND = oldCommand
    if (oldClaude === undefined) delete process.env.AC_CLAUDE_COMMAND
    else process.env.AC_CLAUDE_COMMAND = oldClaude
  })
  await writeFile(join(root, 'draft.md'), '# My Markdown example\n')
  await writeFile(join(other, 'draft.txt'), 'My text example.')
  await symlink(other, join(root, 'linked'))
  const cli = async (file: string) =>
    runCli({
      cwd: root,
      argv: [
        'writing',
        'example.create',
        '--data',
        JSON.stringify({
          profileId: profile.id,
          input: { title: file, classification: 'user-authored', format: 'social-post' },
        }),
        '--text-file',
        file,
        '--json',
      ],
    })
  assert.equal((await cli('draft.md')).exitCode, 0)
  assert.equal((await cli(join(other, 'draft.txt'))).exitCode, 0)
  assert.equal((await cli('../second/draft.txt')).exitCode, 7)
  assert.equal((await cli('linked/draft.txt')).exitCode, 7)
  assert.equal((await context(profile.id)).context.examples.length, 2)
  assert.equal(fetchMock.mock.callCount(), 0)
  await assert.rejects(readFile(marker), { code: 'ENOENT' })
})

test(
  'same-origin writing and generation APIs share core operations and accept no filesystem paths',
  { timeout: 30_000 },
  async (t) => {
    const { root } = await fixture({ t })
    const { createServer } = await import('vite')
    const { agentCenterApiPlugin } = await import('../src/server/agentCenterApi')
    const server = await createServer({
      root,
      configFile: false,
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { host: '127.0.0.1', port: 0, hmr: false },
      plugins: [agentCenterApiPlugin({ root })],
    })
    t.after(() => server.close())
    await server.listen()
    const address = server.httpServer?.address()
    assert.ok(address && typeof address === 'object')
    const url = `http://127.0.0.1:${address.port}/api/writing`
    const send = (body: unknown, origin?: string) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(origin ? { Origin: origin } : {}),
        },
        body: JSON.stringify(body),
      })
    assert.equal((await fetch(url)).status, 405)
    assert.equal(
      (await send({ operation: 'profile.list' }, 'https://example.com')).status,
      403,
    )
    assert.equal(
      (await send({ operation: 'profile.list', root: '/another/project' })).status,
      400,
    )
    const generationUrl = new URL('/api/content/generation', url)
    assert.equal((await fetch(generationUrl)).status, 405)
    const generation = (body: unknown, origin?: string) =>
      fetch(generationUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(origin ? { Origin: origin } : {}),
        },
        body: JSON.stringify(body),
      })
    assert.equal(
      (await generation({ operation: 'opportunities' }, 'https://example.com')).status,
      403,
    )
    assert.equal(
      (await generation({ operation: 'opportunities', root: '/another/project' })).status,
      400,
    )
    const opportunities = await generation({ operation: 'opportunities' })
    assert.equal(opportunities.status, 200)
    assert.equal(opportunities.headers.get('Cache-Control'), 'no-store')
    const created = await send({
      operation: 'profile.create',
      scope: 'personal',
      input: { name: 'API writer' },
    })
    assert.equal(created.status, 200)
    assert.equal(created.headers.get('Cache-Control'), 'no-store')
    const { profile } = (await created.json()) as { profile: Profile }
    const loaded = await send({ operation: 'profile.get', id: profile.id })
    assert.equal(loaded.status, 200)
    assert.equal((await loaded.json()).profile.name, 'API writer')
  },
)

test('global writing style applies across projects with optional per-project override', async (t) => {
  const { call, root, other } = await fixture({ t })
  const initial = (await call({ operation: 'style.get' })) as {
    style: {
      global: { prompt: string }
      project: { override: boolean; prompt: string }
      effective: { source: string; prompt: string }
    }
  }
  assert.equal(initial.style.effective.source, 'none')

  const afterGlobal = (await call({
    operation: 'style.save',
    scope: 'global',
    prompt: 'Write plainly and directly.',
  })) as typeof initial
  assert.equal(afterGlobal.style.global.prompt, 'Write plainly and directly.')
  assert.equal(afterGlobal.style.effective.source, 'global')
  assert.equal(afterGlobal.style.effective.prompt, 'Write plainly and directly.')

  // A second project inherits the same global writing style.
  const secondProject = (await writingRequest({
    root: other,
    request: { operation: 'style.get' },
  })) as typeof initial
  assert.equal(secondProject.style.effective.source, 'global')
  assert.equal(secondProject.style.effective.prompt, 'Write plainly and directly.')

  // Overriding on the first project leaves the second project on the global style.
  const afterOverride = (await call({
    operation: 'style.save',
    scope: 'project',
    override: true,
    prompt: 'Keep release notes punchy and technical.',
  })) as typeof initial
  assert.equal(afterOverride.style.project.override, true)
  assert.equal(afterOverride.style.effective.source, 'project')
  assert.equal(
    afterOverride.style.effective.prompt,
    'Keep release notes punchy and technical.',
  )
  const secondStillGlobal = (await writingRequest({
    root: other,
    request: { operation: 'style.get' },
  })) as typeof initial
  assert.equal(secondStillGlobal.style.effective.source, 'global')

  // Turning off the override falls back to the global style.
  const reverted = (await writingRequest({
    root,
    request: {
      operation: 'style.save',
      scope: 'project',
      override: false,
      prompt: '',
    },
  })) as typeof initial
  assert.equal(reverted.style.project.override, false)
  assert.equal(reverted.style.effective.source, 'global')
  assert.equal(reverted.style.effective.prompt, 'Write plainly and directly.')

  // Content Agent conversations receive the effective writing style (global or project override).
  const { conversationInstructions } =
    await import('../src/server/agents/conversationInstructions/conversationInstructions')
  const withGlobal = await conversationInstructions({
    root,
    typeId: 'content-agent',
    typeName: 'Content Agent',
    systemPrompt: 'Help draft posts.',
  })
  assert.match(withGlobal, /Writing style \(global\):\nWrite plainly and directly\./)
  assert.ok(withGlobal.includes('`content/posts/<slug>/index.md`'))
  assert.ok(withGlobal.includes('`features/<feature-id>/content/posts/<slug>/index.md`'))

  const nonContent = await conversationInstructions({
    root,
    typeId: 'task',
    typeName: 'Task',
    systemPrompt: 'Help with tasks.',
  })
  assert.doesNotMatch(nonContent, /Writing style \(/)
  assert.ok(!nonContent.includes('`content/posts/<slug>/index.md`'))

  await call({
    operation: 'style.save',
    scope: 'project',
    override: true,
    prompt: 'Short launch notes only.',
  })
  const withOverride = await conversationInstructions({
    root,
    typeId: 'content-agent',
    typeName: 'Content Agent',
    systemPrompt: 'Help draft posts.',
    subject: { kind: 'post', contentId: 'post-123' },
  })
  assert.match(
    withOverride,
    /Writing style \(project override\):\nShort launch notes only\./,
  )
  assert.match(withOverride, /front matter id is `post-123`/)
  assert.match(withOverride, /status: published/)

  const { CONTENT_AGENT_TYPE_PROMPT } = await import('../src/schemas/agentType.schema')
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /status: published/)
  assert.doesNotMatch(CONTENT_AGENT_TYPE_PROMPT, /leave the editorial status/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Video creation \(HyperFrames\)/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Make every post video with HyperFrames/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /This works the same for every agent runtime/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /~\/\.agents\/skills\/hyperframes\//)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /npx --yes hyperframes@latest/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Follow the Video style in these instructions/)
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /Agent Center's video tools are listed in these instructions/,
  )
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /ask the person before running against production/,
  )
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /`<post folder name>\/` inside the video work folder named in these instructions/,
  )
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /npm run post-video/)
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /Never rebuild, mock, or animate the product UI itself/,
  )
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Writing a post/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /read the other posts under `content\/posts\/`/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /One idea per post/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /at most 280 characters/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Leave out internal names/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /every video in the post folder is in `media`/)
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /add entries to the `schedule` list in its `index\.md` front matter/,
  )
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /`x:@SocialSeedHQ`/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /removes the entry once it is sent/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Do not ask the person to confirm it/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Never edit Agent Center's publishing queue/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /`destination` is `portfolio`/)
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /Posting to X and the portfolio \(step by step\)/,
  )
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /content\/changelogs\/<slug>\/index\.mdx/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /`<first 12 hex of sha256>-<name>\.mp4`/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /`publishing_accounts`/)
  // The raw table also holds accounts this project does not publish to.
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /Never take destinations from the local database table `publishing_accounts`/,
  )
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /`content\/x\/<post-folder-name>\.txt`/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Do not add a link to the portfolio page/)
  assert.doesNotMatch(CONTENT_AGENT_TYPE_PROMPT, /23-character link/)
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Do not include portfolio links in posts/)
  assert.match(
    CONTENT_AGENT_TYPE_PROMPT,
    /Never post a post without its video, to any destination/,
  )
  assert.match(CONTENT_AGENT_TYPE_PROMPT, /Never edit Agent Center's publishing queue/)
})
