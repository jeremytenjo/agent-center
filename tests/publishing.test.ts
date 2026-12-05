import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { loadContent, mutateContent } from '../src/core/content/contentIndex/contentIndex'
import {
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { publishingAccounts } from '../src/core/publishing/publishingAccounts/publishingAccounts'
import {
  PublishingFailure,
  publishingRegistry,
  type PublishingAdapter,
} from '../src/core/publishing/publishingAdapters/publishingAdapters'
import { xAdapter } from '../src/core/publishing/publishingAdapters/x/x'
import { linkedInAdapter } from '../src/core/publishing/publishingAdapters/linkedIn/linkedIn'
import { githubReleasesAdapter } from '../src/core/publishing/publishingAdapters/githubReleases/githubReleases'
import { publishingPreview } from '../src/core/publishing/publishingPreview/publishingPreview'
import { publishingQueue } from '../src/core/publishing/publishingQueue/publishingQueue'
import { publishingRequest } from '../src/core/publishing/publishingRequest/publishingRequest'
import { publicationSelection } from '../src/schemas/publishing.schema'

const token = 'mock-access-token'
const credential = async () => ({ credential: { accessToken: token } })
const number = '42'

async function fixture(props: {
  t: TestContext
  publish?: PublishingAdapter['publish']
  body?: string
}) {
  const root = await mkdtemp(join(tmpdir(), 'agent-publishing-'))
  props.t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  const result = await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: { title: 'Publishing fixture', status: 'approved', type: 'article' },
      body: props.body ?? 'Exact approved publication.\n',
    },
  })
  assert.ok('entry' in result && result.entry)
  const adapter: PublishingAdapter = {
    contractVersion: 1,
    version: 1,
    id: 'future-destination',
    label: 'Future destination',
    capabilities: ['text', 'immediate', 'identity', 'threads', 'images'],
    async validate(props) {
      return {
        errors: props.payload.text.some((text) => text.includes('invalid'))
          ? ['Invalid fixture text']
          : [],
        warnings: [],
      }
    },
    async connect() {
      return {
        identity: {
          externalId: number,
          displayName: 'Fixture account',
          permissions: ['write'],
          capabilities: ['text', 'immediate', 'identity', 'threads', 'images'],
        },
      }
    },
    publish:
      props.publish ??
      (async () => ({
        receipt: {
          id: number,
          url: 'https://example.com/posts/42',
          at: new Date().toISOString(),
          verification: 'provider-confirmed',
        },
      })),
  }
  const { entries: adapters } = publishingRegistry({ adapters: [adapter] })
  const { account } = await publishingAccounts({
    project,
    readCredential: credential,
  }).connect({
    project,
    adapter,
    reference: 'fixture',
    ownership: 'project',
  })
  const selection = publicationSelection.parse({
    accountId: account.id,
    contentId: result.entry.id,
    destination: adapter.id,
    projectId: project.projectId,
  })
  return { project, root, adapter, adapters, selection, entry: result.entry, account }
}

test('a future adapter registers, validates, schedules, claims once and records without a core change', async (t) => {
  let calls = 0
  const result = await fixture({
    t,
    publish: async (props) => {
      calls += 1
      assert.equal(props.token, token)
      assert.deepEqual(props.payload.text, ['Exact approved publication.\n'])
      return {
        receipt: {
          id: 'scheduled-42',
          at: new Date().toISOString(),
          verification: 'provider-confirmed',
        },
      }
    },
  })
  assert.throws(
    () => publishingRegistry({ adapters: [result.adapter, result.adapter] }),
    /duplicate/,
  )
  const scheduledAt = new Date(Date.now() + 60_000)
  let now = Date.now()
  const args = {
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
    now: () => now,
  }
  const queue = publishingQueue(args)
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: {
      ...result.selection,
      scheduledAt: scheduledAt.toISOString(),
      timeZone: 'America/Toronto',
    },
  })
  assert.deepEqual(preview.errors, [])
  const { job } = queue.submit({ preview })
  assert.equal(job.status, 'scheduled')
  assert.throws(() => queue.submit({ preview }), /already/)
  assert.deepEqual(await queue.process(), { processed: false })
  now = scheduledAt.getTime()
  closeDatabase({})
  const reopened = publishingQueue(args)
  await Promise.all([reopened.process(), reopened.process()])
  assert.equal(calls, 1)
  assert.equal(reopened.details({ id: job.id }).job.status, 'published')
  const { entry } = await loadContent({ project: result.project, id: result.entry.id })
  assert.equal(entry.metadata.status, 'approved')
  assert.equal(entry.metadata.publications[0].id, job.id)
  assert.equal(entry.metadata.publications[0].accountId, result.account.id)
  assert.equal(entry.metadata.publications[0].externalId, 'scheduled-42')
  assert.deepEqual(
    (
      await publishingPreview({
        project: result.project,
        adapter: result.adapter,
        selection: {
          ...result.selection,
          scheduledAt: scheduledAt.toISOString(),
          timeZone: 'America/Toronto',
        },
        executing: true,
      })
    ).preview.fingerprint,
    preview.fingerprint,
  )
})

test('a stale content or media approval never sends', async (t) => {
  const result = await fixture({
    t,
    publish: async () => assert.fail('A stale job must never send'),
  })
  const { project, adapter, selection } = result
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
  assert.ok(result.entry.token)
  await mutateContent({
    project,
    attachment: png,
    request: {
      action: 'attach',
      id: result.entry.id,
      expected: result.entry.token,
      name: 'selected.png',
    },
  })
  const { entry } = await loadContent({ project, id: result.entry.id })
  assert.ok(entry.token)
  await mutateContent({
    project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token,
      fields: { status: 'approved' },
    },
  })
  const { preview } = await publishingPreview({
    project,
    adapter,
    selection: { ...selection, media: ['selected.png'] },
  })
  assert.deepEqual(preview.errors, [])
  const queue = publishingQueue({
    project,
    adapters: result.adapters,
    readCredential: credential,
  })
  const { job } = queue.submit({ preview })
  await writeFile(
    join(result.root, result.entry.path, 'selected.png'),
    Buffer.concat([png, Buffer.from([1])]),
  )
  await queue.process()
  assert.equal(queue.details({ id: job.id }).job.status, 'failed')
})

test('an ambiguous thread segment stops further sends and preserves confirmed references', async (t) => {
  const parts: number[] = []
  const result = await fixture({
    t,
    body: 'One.\n\nTwo.\n\nThree.\n',
    publish: async (props) => {
      parts.push(props.part)
      if (props.part === 1) throw new PublishingFailure('uncertain', 'Remote timeout.')
      return {
        receipt: {
          id: String(props.part),
          at: new Date().toISOString(),
          verification: 'provider-confirmed',
        },
      }
    },
  })
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: { ...result.selection, segments: ['One.', 'Two.', 'Three.'] },
  })
  assert.deepEqual(preview.errors, [])
  const queue = publishingQueue({
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
  })
  const { job } = queue.submit({ preview })
  await queue.process()
  assert.equal(queue.details({ id: job.id }).job.status, 'reconcile')
  assert.throws(() => queue.recover({ id: job.id }), /confirmed remote/)
  await queue.process()
  assert.deepEqual(parts, [0, 1])
  queue.reconcile({
    id: job.id,
    receipt: { id: '1', at: new Date().toISOString(), verification: 'user-confirmed' },
  })
  assert.equal(queue.details({ id: job.id }).job.status, 'partial')
  queue.recover({ id: job.id })
  await queue.process()
  assert.deepEqual(parts, [0, 1, 2])
  assert.deepEqual(
    queue.details({ id: job.id }).job.parts.map((part) => part.id),
    ['0', '1', '2'],
  )
})

test('remote success survives a repository write failure and can be recorded without resending', async (t) => {
  let calls = 0
  let move: (() => Promise<void>) | undefined
  const result = await fixture({
    t,
    publish: async () => {
      calls += 1
      await move?.()
      return {
        receipt: {
          id: number,
          at: new Date().toISOString(),
          verification: 'provider-confirmed',
        },
      }
    },
  })
  const original = join(result.root, result.entry.path)
  const moved = join(result.root, 'moved-content')
  move = () => rename(original, moved)
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: result.selection,
  })
  const queue = publishingQueue({
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
  })
  const { job } = queue.submit({ preview })
  await queue.process()
  assert.equal(queue.details({ id: job.id }).job.status, 'reconcile')
  await rename(moved, original)
  queue.recover({ id: job.id })
  await queue.process()
  assert.equal(calls, 1)
  assert.equal(queue.details({ id: job.id }).job.status, 'published')
})

test('manual evidence requires a trusted action and remains separate from editorial status', async (t) => {
  const result = await fixture({ t })
  const selection = { contentId: result.entry.id, destination: 'project-website' }
  const response = await publishingRequest({
    root: result.root,
    request: { operation: 'preview', selection },
  })
  assert.ok('preview' in response && response.preview)
  const request = {
    operation: 'record',
    selection,
    fingerprint: response.preview.fingerprint,
    evidence: {
      url: 'https://example.com/article',
      publishedAt: new Date().toISOString(),
    },
  }
  await assert.rejects(publishingRequest({ root: result.root, request }), /desktop/)
  const { database } = getDatabase({ repositoryRoot: result.root })
  assert.equal(
    database
      .prepare('SELECT COUNT(*) AS count FROM publishing_jobs WHERE project_id = ?')
      .get(result.project.projectId)?.count,
    0,
  )
  await assert.rejects(
    publishingRequest({
      root: result.root,
      trusted: true,
      request: { ...request, fingerprint: '0'.repeat(64) },
    }),
    /preview changed/,
  )
  const confirmation = await publishingRequest({
    root: result.root,
    request,
    trusted: true,
    describe: true,
  })
  assert.ok('confirmation' in confirmation)
  assert.equal(
    database
      .prepare('SELECT COUNT(*) AS count FROM publishing_jobs WHERE project_id = ?')
      .get(result.project.projectId)?.count,
    0,
  )
  await publishingRequest({ root: result.root, request, trusted: true })
  const queued = publishingQueue({ project: result.project, adapters: result.adapters })
  await queued.process()
  assert.equal(queued.list().jobs[0].parts[0].verification, 'user-confirmed')
  // The API can process asynchronously while a second worker observes its claim.
  for (
    let attempt = 0;
    attempt < 20 && queued.list().jobs[0].status !== 'published';
    attempt++
  )
    await new Promise((resolve) => setTimeout(resolve, 10))
  const { entry } = await loadContent({ project: result.project, id: result.entry.id })
  assert.equal(entry.metadata.status, 'approved')
  assert.equal(entry.metadata.publications[0].verification, 'user-confirmed')
  const previous = process.env.AC_FEATURE_ID
  process.env.AC_FEATURE_ID = 'feature-agent'
  try {
    await assert.rejects(
      publishingRequest({ root: result.root, request, trusted: true }),
      /feature agent/,
    )
  } finally {
    if (previous) process.env.AC_FEATURE_ID = previous
    else delete process.env.AC_FEATURE_ID
  }
})

test('provider transports use official routes and treat ambiguous writes conservatively', async (t) => {
  const result = await fixture({ t })
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: result.selection,
  })
  const requests: { url: string; method?: string; body?: string }[] = []
  const { adapter: x } = xAdapter({
    fetch: async (url, init) => {
      requests.push({ url: String(url), method: init?.method, body: String(init?.body) })
      if (requests.length === 1)
        return Response.json({ data: { id: '19', text: 'One' } }, { status: 201 })
      throw new TypeError('network')
    },
  })
  const common = { payload: preview.payload, account: result.account, token, media: [] }
  const { receipt } = await x.publish!({ ...common, part: 0, previous: [] })
  await assert.rejects(
    x.publish!({ ...common, part: 1, previous: [receipt] }),
    (error: unknown) => error instanceof PublishingFailure && error.kind === 'uncertain',
  )
  assert.equal(requests[0].url, 'https://api.x.com/2/tweets')
  assert.equal(JSON.parse(requests[1].body ?? '').reply.in_reply_to_tweet_id, '19')
  const { adapter: linkedin } = linkedInAdapter({
    fetch: async (url, init) => {
      assert.equal(String(url), 'https://api.linkedin.com/v2/ugcPosts')
      assert.equal(JSON.parse(String(init?.body)).author, 'urn:li:person:42')
      return new Response(null, {
        status: 201,
        headers: { 'x-restli-id': 'urn:li:share:42' },
      })
    },
  })
  assert.equal(
    (await linkedin.publish!({ ...common, part: 0, previous: [] })).receipt.id,
    'urn:li:share:42',
  )
  const { adapter: github } = githubReleasesAdapter({
    fetch: async (url, init) => {
      if (init?.method === 'GET') return new Response(null, { status: 404 })
      assert.equal(String(url), 'https://api.github.com/repos/example/repo/releases')
      assert.equal(JSON.parse(String(init?.body)).target_commitish, 'a'.repeat(40))
      return Response.json(
        {
          id: 10,
          draft: true,
          tag_name: 'v1.0',
          published_at: null,
          html_url: 'https://github.com/example/repo/releases/tag/v1.0',
        },
        { status: 201 },
      )
    },
  })
  assert.equal(
    (
      await github.publish!({
        ...common,
        part: 0,
        previous: [],
        account: { ...result.account, externalId: 'example/repo' },
        payload: {
          ...preview.payload,
          options: {
            revision: 'a'.repeat(40),
            tag: 'v1.0',
            draft: true,
            allowTagCreation: true,
          },
        },
      })
    ).receipt.draft,
    true,
  )
})

test('scheduling replacement is atomic and missed jobs require a new explicit time', async (t) => {
  const result = await fixture({
    t,
    publish: async () => assert.fail('Missed content must not send'),
  })
  const starting = Date.now()
  let now = starting
  const queue = publishingQueue({
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
    now: () => now,
  })
  const first = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: {
      ...result.selection,
      scheduledAt: new Date(starting + 60_000).toISOString(),
    },
  })
  const old = queue.submit(first)
  now += 16 * 60_000
  await queue.process()
  assert.equal(queue.details({ id: old.job.id }).job.status, 'missed')
  const second = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: { ...result.selection, scheduledAt: new Date(now + 60_000).toISOString() },
  })
  assert.throws(() => queue.submit(second), /already/)
  const replacement = queue.submit({ ...second, replaces: old.job.id })
  assert.equal(queue.details({ id: old.job.id }).job.status, 'cancelled')
  assert.equal(replacement.job.status, 'scheduled')
  queue.cancel({ id: replacement.job.id })
  now += 60_000
  assert.deepEqual(await queue.process(), { processed: false })
})

test('account isolation, connection expiry and known rate limits gate execution', async (t) => {
  let attempts = 0
  const started = Date.now()
  let now = started
  const result = await fixture({
    t,
    publish: async () => {
      attempts += 1
      if (attempts === 1)
        throw new PublishingFailure(
          'retryable',
          'Provider rate limit.',
          started + 120_000,
        )
      return {
        receipt: {
          id: 'retried',
          at: new Date().toISOString(),
          verification: 'provider-confirmed',
        },
      }
    },
  })
  const other = await fixture({ t })
  assert.throws(
    () => publishingAccounts({ project: other.project }).find({ id: result.account.id }),
    /unavailable/,
  )
  const queue = publishingQueue({
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
    now: () => now,
  })
  const prepared = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: result.selection,
  })
  const { job } = queue.submit(prepared)
  await queue.process()
  assert.equal(queue.details({ id: job.id }).job.dueAt, started + 120_000)
  assert.deepEqual(await queue.process(), { processed: false })
  now += 120_000
  await queue.process()
  assert.equal(queue.details({ id: job.id }).job.status, 'published')
  assert.equal(attempts, 2)
  const second = await publishingAccounts({
    project: result.project,
    readCredential: credential,
  }).connect({
    project: result.project,
    adapter: result.adapter,
    reference: 'personal-fixture',
    ownership: 'personal',
  })
  assert.equal(
    publishingAccounts({ project: other.project }).find({ id: second.account.id }).account
      .id,
    second.account.id,
  )
  const expired = publishingAccounts({
    project: result.project,
    readCredential: async () => ({
      credential: { accessToken: token, expiresAt: Date.now() - 1 },
    }),
  })
  await assert.rejects(
    expired.credentials({
      id: second.account.id,
      adapter: result.adapter,
      project: result.project,
    }),
    /expired/,
  )
  expired.disconnect({ id: second.account.id })
  assert.throws(
    () => expired.find({ id: second.account.id, active: true }),
    /unavailable/,
  )
})

test('expired worker claims return preparation to the queue but hold uncertain writes for reconciliation', async (t) => {
  const result = await fixture({
    t,
    publish: async () => assert.fail('No stale claim may send'),
  })
  const now = Date.now()
  const queue = publishingQueue({
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
    now: () => now,
  })
  const prepared = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: result.selection,
  })
  const { job } = queue.submit(prepared)
  const { database } = getDatabase({ repositoryRoot: result.root })
  database
    .prepare(
      "UPDATE publishing_jobs SET status = 'publishing', claim = 'abandoned', lease_until = ? WHERE id = ?",
    )
    .run(now - 1, job.id)
  assert.deepEqual(await queue.process(), { processed: false })
  assert.equal(queue.details({ id: job.id }).job.status, 'reconcile')
})

test('the X adapter prepares chunked MP4 uploads through documented endpoints', async () => {
  const routes: string[] = []
  const { adapter } = xAdapter({
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname
      routes.push(path)
      if (path.endsWith('/initialize')) {
        assert.equal(JSON.parse(String(init?.body)).media_type, 'video/mp4')
        return Response.json({ data: { id: '19', expires_after_secs: 300 } })
      }
      if (path.endsWith('/append')) {
        assert.equal(JSON.parse(String(init?.body)).segment_index, 0)
        return Response.json({ data: {} })
      }
      if (path.endsWith('/finalize'))
        return Response.json({
          data: { id: '19', processing_info: { state: 'succeeded' } },
        })
      return Response.json({ data: {} })
    },
  })
  const { prepared } = await adapter.prepareMedia!({
    token,
    signal: AbortSignal.timeout(10_000),
    media: {
      bytes: Buffer.alloc(32),
      info: {
        name: 'fixture.mp4',
        fingerprint: '0'.repeat(64),
        size: 32,
        alt: 'An approved fixture description.',
      },
    },
  })
  assert.deepEqual(routes, [
    '/2/media/upload/initialize',
    '/2/media/upload/19/append',
    '/2/media/upload/19/finalize',
    '/2/media/metadata',
  ])
  assert.equal(prepared.remoteId, '19')
})

test('the existing scheduler command processes approved jobs with Electron closed', async (t) => {
  const result = await fixture({ t })
  const profile = await mkdtemp(join(tmpdir(), 'agent-publishing-scheduler-'))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const { registerProject } = await import('../desktop/projects/projects')
  registerProject({
    directory: result.root,
    file: join(profile, 'projects.json'),
    legacyFile: join(profile, 'project.json'),
  })
  const { websiteAdapter } =
    await import('../src/core/publishing/publishingAdapters/website/website')
  const { entries: adapters } = publishingRegistry({ adapters: [websiteAdapter] })
  const queue = publishingQueue({ project: result.project, adapters })
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: websiteAdapter,
    selection: publicationSelection.parse({
      contentId: result.entry.id,
      destination: websiteAdapter.id,
    }),
  })
  const { job } = queue.submit({
    preview,
    receipt: {
      url: 'https://example.com/published-fixture',
      at: new Date().toISOString(),
      verification: 'user-confirmed',
    },
  })
  execFileSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'src/cli/ac.ts',
      'activity',
      'external',
      'poll',
      '--scheduled',
      '--json',
    ],
    {
      env: {
        ...process.env,
        AGENT_CENTER_USER_DATA: profile,
        AC_FEATURE_ID: undefined,
        AC_ROOT: undefined,
      },
      encoding: 'utf8',
      timeout: 15_000,
    },
  )
  assert.equal(queue.details({ id: job.id }).job.status, 'published')
})

test('publishing upgrades its first migration without replacing queued records', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { migrateDatabase } =
    await import('../src/core/database/migrateDatabase/migrateDatabase')
  const { publishingDatabaseSchema } =
    await import('../src/core/publishing/publishingDatabaseSchema/publishingDatabaseSchema')
  const database = new DatabaseSync(':memory:')
  try {
    const initial = {
      ...publishingDatabaseSchema,
      migrations: publishingDatabaseSchema.migrations.slice(0, 1),
    }
    migrateDatabase({ database, schemas: [initial] })
    database.exec(`
      INSERT INTO publishing_jobs (
        id, project_id, checkout, content_id, destination, fingerprint, duplicate_key,
        payload, status, created_at, due_at, expires_at
      ) VALUES ('job', 'project', '/checkout', 'entry', 'manual', 'fingerprint', 'payload',
        '{}', 'recording', 1, 1, 2)
    `)
    migrateDatabase({ database, schemas: [publishingDatabaseSchema] })
    const row = database
      .prepare("SELECT status, prepared FROM publishing_jobs WHERE id = 'job'")
      .get()
    assert.equal(row?.status, 'recording')
    assert.equal(row?.prepared, '[]')
    assert.ok(
      database
        .prepare(
          "SELECT name FROM sqlite_schema WHERE name = 'publishing_refresh_leases'",
        )
        .get(),
    )
  } finally {
    database.close()
  }
})
