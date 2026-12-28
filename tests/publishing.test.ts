import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import {
  assertTestIsolation,
  isPrimaryDataFile,
  primaryUserDataDirectory,
} from '../src/core/database/databaseIsolation/databaseIsolation'
import {
  databaseFileName,
  resolveDatabasePath,
} from '../src/core/database/resolveDatabasePath/resolveDatabasePath'
import {
  loadContent,
  mutateContent,
} from '../src/modules/content/core/content/contentIndex/contentIndex'
import {
  closeDatabase,
  getDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { publishingAccounts } from '../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'
import {
  PublishingFailure,
  publishingRegistry,
  type PublishingAccount,
  type PublishingAdapter,
} from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import { xAdapter } from '../src/modules/content/core/publishing/publishingAdapters/x/x'
import { linkedInAdapter } from '../src/modules/content/core/publishing/publishingAdapters/linkedIn/linkedIn'
import { publishingPreview } from '../src/modules/content/core/publishing/publishingPreview/publishingPreview'
import { publishingQueue } from '../src/modules/content/core/publishing/publishingQueue/publishingQueue'
import { publishingRequest } from '../src/modules/content/core/publishing/publishingRequest/publishingRequest'
import { runPublishingWorker } from '../src/modules/content/core/publishing/runPublishingWorker/runPublishingWorker'
import { peekPublishingSchedule } from '../src/modules/content/core/publishing/peekPublishingSchedule/peekPublishingSchedule'
import {
  publishingEditorialStatus,
  syncEditorialStatus,
} from '../src/modules/content/core/publishing/syncEditorialStatus/syncEditorialStatus'
import { publicationSelection } from '../src/schemas/publishing.schema'

// These tests connect fixture accounts ("Fixture account", `future-destination`).
// Before the isolation guard, a run wrote them into the installation's database;
// they must only ever reach this run's own database.
test('publishing tests write only to an isolated database', () => {
  const { databasePath } = resolveDatabasePath({})
  assert.equal(
    isPrimaryDataFile({ target: databasePath, fileName: databaseFileName }).primary,
    false,
  )
  assert.throws(
    () =>
      assertTestIsolation({ target: primaryDatabasePath(), fileName: databaseFileName }),
    /isolated database/,
  )
})

const primaryDatabasePath = () =>
  join(primaryUserDataDirectory({}).userDataDirectory, databaseFileName)

const token = 'mock-access-token'
const credential = async () => ({ credential: { accessToken: token } })
const number = '42'
const mockAccount: PublishingAccount = {
  id: '00000000-0000-4000-8000-000000000001',
  destination: 'fixture',
  externalId: '42',
  displayName: 'Fixture account',
  permissions: [],
  capabilities: [],
  checkedAt: 0,
  connected: true,
}

async function fixture(props: {
  t: TestContext
  publish?: PublishingAdapter['publish']
  update?: PublishingAdapter['update']
  remove?: PublishingAdapter['remove']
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
  const capabilities: PublishingAdapter['capabilities'] = [
    'text',
    'immediate',
    'identity',
    'threads',
    'images',
    ...(props.update ? (['update'] as const) : []),
    ...(props.remove ? (['delete'] as const) : []),
  ]
  const adapter: PublishingAdapter = {
    contractVersion: 1,
    version: 1,
    id: 'future-destination',
    label: 'Future destination',
    capabilities,
    update: props.update,
    remove: props.remove,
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
          capabilities,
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

test('manual evidence requires a trusted action and marks the post published', async (t) => {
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
  await runPublishingWorker({ project: result.project })
  assert.equal(queued.list().jobs[0].parts[0].verification, 'user-confirmed')
  // The API processes asynchronously too; whichever worker records the job
  // moves the post to published.
  const status = async () =>
    (await loadContent({ project: result.project, id: result.entry.id })).entry.metadata
      .status
  for (let attempt = 0; attempt < 50 && (await status()) !== 'published'; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  const { entry } = await loadContent({ project: result.project, id: result.entry.id })
  assert.equal(entry.metadata.status, 'published')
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
  // A global account is usable in another project once that project selects it.
  assert.throws(
    () => publishingAccounts({ project: other.project }).find({ id: second.account.id }),
    /unavailable/,
  )
  publishingAccounts({ project: other.project }).selectForProject({
    id: second.account.id,
  })
  publishingAccounts({ project: result.project }).selectForProject({
    id: second.account.id,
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
    account: mockAccount,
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
    await import('../src/modules/content/core/publishing/publishingAdapters/website/website')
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
    await import('../src/modules/content/core/publishing/publishingDatabaseSchema/publishingDatabaseSchema')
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

test('the registry requires edit and delete hooks to match their declared capabilities', () => {
  const base: PublishingAdapter = {
    contractVersion: 1,
    version: 1,
    id: 'edit-fixture',
    label: 'Edit fixture',
    capabilities: ['text', 'identity', 'update'],
    validate: async () => ({ errors: [], warnings: [] }),
    connect: async () => ({
      identity: {
        externalId: '1',
        displayName: 'One',
        permissions: [],
        capabilities: [],
      },
    }),
  }
  assert.throws(() => publishingRegistry({ adapters: [base] }), /Invalid/)
  assert.throws(
    () =>
      publishingRegistry({
        adapters: [
          {
            ...base,
            capabilities: ['text', 'delete'],
            connect: undefined,
            remove: async () => ({ removed: true }),
          },
        ],
      }),
    /Invalid/,
  )
  assert.doesNotThrow(() =>
    publishingRegistry({
      adapters: [
        {
          ...base,
          update: async (props) => ({ receipt: props.receipt }),
        },
      ],
    }),
  )
})

test('remote deletion removes thread replies first, withdraws the record and allows republication', async (t) => {
  let sent = 0
  const removed: string[] = []
  let failOn: string | undefined
  const result = await fixture({
    t,
    body: 'First approved segment.\n\nSecond approved segment.\n',
    publish: async () => {
      sent += 1
      return {
        receipt: {
          id: 'part-' + sent,
          url: 'https://example.com/posts/part-' + sent,
          at: new Date().toISOString(),
          verification: 'provider-confirmed',
        },
      }
    },
    remove: async (props) => {
      if (props.receipt.id === failOn) throw new PublishingFailure('retryable', 'Busy.')
      removed.push(props.receipt.id!)
      return { removed: true }
    },
  })
  const queue = publishingQueue({
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
  })
  const selection = {
    ...result.selection,
    segments: ['First approved segment.', 'Second approved segment.'],
  }
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection,
  })
  assert.deepEqual(preview.errors, [])
  const { job } = queue.submit({ preview })
  await queue.process()
  assert.equal(queue.details({ id: job.id }).job.status, 'published')
  const published = await loadContent({ project: result.project, id: result.entry.id })
  assert.ok(published.entry.token)
  await mutateContent({
    project: result.project,
    request: {
      action: 'update',
      id: result.entry.id,
      expected: published.entry.token,
      fields: { status: 'published' },
    },
  })

  failOn = 'part-1'
  await assert.rejects(queue.remove({ id: job.id }), /Busy/)
  const halfway = queue.details({ id: job.id }).job
  assert.equal(halfway.status, 'published')
  assert.match(halfway.diagnostic ?? '', /1 of 2 parts were deleted/)
  assert.deepEqual(removed, ['part-2'])

  failOn = undefined
  assert.equal((await queue.remove({ id: job.id })).job.status, 'removed')
  assert.deepEqual(removed, ['part-2', 'part-1'])
  const { entry } = await loadContent({ project: result.project, id: result.entry.id })
  assert.equal(entry.metadata.publications[0].status, 'withdrawn')
  assert.equal(entry.metadata.status, 'approved')

  const { preview: again } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection,
  })
  assert.deepEqual(again.errors, [])
  assert.equal(queue.submit({ preview: again }).job.status, 'ready')
})

test('remote edits require a fresh approved preview and record the new payload', async (t) => {
  const edits: string[] = []
  let failing = false
  const result = await fixture({
    t,
    update: async (props) => {
      if (failing) throw new PublishingFailure('uncertain', 'Timed out.')
      edits.push(props.payload.text[0])
      assert.equal(props.previous.text[0], 'Exact approved publication.\n')
      return {
        receipt: { ...props.receipt, url: 'https://example.com/posts/42?edited' },
      }
    },
  })
  const queue = publishingQueue({
    project: result.project,
    adapters: result.adapters,
    readCredential: credential,
  })
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: result.selection,
  })
  const { job } = queue.submit({ preview })
  await queue.process()
  await assert.rejects(queue.update({ id: job.id, preview }), /matches the published/)

  const { entry } = await loadContent({ project: result.project, id: result.entry.id })
  assert.ok(entry.token)
  await mutateContent({
    project: result.project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token,
      fields: { status: 'approved' },
      body: 'Corrected approved publication.\n',
    },
  })
  const { preview: edited } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: result.selection,
  })
  assert.deepEqual(edited.errors, [])

  failing = true
  await assert.rejects(queue.update({ id: job.id, preview: edited }), /Timed out/)
  const failed = queue.details({ id: job.id }).job
  assert.equal(failed.status, 'published')
  assert.match(failed.diagnostic ?? '', /safe/)

  failing = false
  const { job: updated } = await queue.update({ id: job.id, preview: edited })
  assert.equal(updated.status, 'published')
  assert.equal(updated.fingerprint, edited.fingerprint)
  assert.deepEqual(edits, ['Corrected approved publication.\n'])
  const { entry: recorded } = await loadContent({
    project: result.project,
    id: result.entry.id,
  })
  assert.equal(recorded.metadata.publications[0].fingerprint, edited.fingerprint)
  assert.equal(
    recorded.metadata.publications[0].url,
    'https://example.com/posts/42?edited',
  )
})

test('LinkedIn uploads media through the Assets API, posts as an organization and deletes posts', async () => {
  const requests: { url: string; method?: string; body?: unknown }[] = []
  const organization = { ...mockAccount, externalId: 'organization:7' }
  const { adapter } = linkedInAdapter({
    fetch: async (input, init) => {
      const url = String(input)
      requests.push({
        url,
        method: init?.method,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
      })
      if (url.includes('/organizationAcls'))
        return Response.json({
          elements: [{ organization: 'urn:li:organization:7', role: 'ADMINISTRATOR' }],
        })
      if (url.endsWith('/organizations/7'))
        return Response.json({ localizedName: 'Acme' })
      if (url.endsWith('/assets?action=registerUpload'))
        return Response.json({
          value: {
            asset: 'urn:li:digitalmediaAsset:C5',
            uploadMechanism: {
              'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': {
                uploadUrl: 'https://api.linkedin.com/mediaUpload/C5',
              },
            },
          },
        })
      if (url.endsWith('/mediaUpload/C5')) return new Response(null, { status: 201 })
      if (url.endsWith('/assets/C5'))
        return Response.json({ recipes: [{ status: 'AVAILABLE' }] })
      if (url.endsWith('/ugcPosts'))
        return new Response(null, {
          status: 201,
          headers: { 'x-restli-id': 'urn:li:ugcPost:9' },
        })
      if (init?.method === 'DELETE') return new Response(null, { status: 404 })
      throw new Error('Unexpected request ' + url)
    },
  })
  const project = { repositoryRoot: '/', projectId: 'p' } as never
  const { identity } = await adapter.connect!({
    token,
    target: 'urn:li:organization:7',
    project,
  })
  assert.equal(identity.externalId, 'organization:7')
  assert.equal(identity.displayName, 'Acme')
  const info = { name: 'chart.png', fingerprint: '0'.repeat(64), size: 4, alt: 'A chart' }
  const { prepared } = await adapter.prepareMedia!({
    token,
    account: organization,
    signal: AbortSignal.timeout(10_000),
    media: { info, bytes: Buffer.from('png!') },
  })
  assert.equal(
    (requests[2].body as { registerUploadRequest: { owner: string } })
      .registerUploadRequest.owner,
    'urn:li:organization:7',
  )
  assert.equal(requests[3].method, 'PUT')
  const { receipt } = await adapter.publish!({
    token,
    account: organization,
    part: 0,
    previous: [],
    media: [],
    prepared: [prepared],
    payload: {
      projectId: 'p',
      contentId: 'c',
      revision: 'r',
      destination: 'linkedin',
      adapterVersion: 2,
      title: 'T',
      text: ['Hello'],
      media: [info],
      options: {},
    },
  })
  const post = requests.at(-1)!.body as {
    author: string
    specificContent: Record<string, { shareMediaCategory: string; media: unknown[] }>
  }
  assert.equal(post.author, 'urn:li:organization:7')
  assert.equal(
    post.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory,
    'IMAGE',
  )
  assert.deepEqual(post.specificContent['com.linkedin.ugc.ShareContent'].media, [
    {
      status: 'READY',
      media: 'urn:li:digitalmediaAsset:C5',
      description: { text: 'A chart' },
    },
  ])
  assert.deepEqual(
    await adapter.remove!({
      token,
      account: organization,
      receipt,
      payload: {} as never,
    }),
    { removed: true },
  )
  assert.equal(
    requests.at(-1)!.url,
    'https://api.linkedin.com/v2/ugcPosts/urn%3Ali%3AugcPost%3A9',
  )

  const { adapter: hostile } = linkedInAdapter({
    fetch: async () =>
      Response.json({
        value: {
          asset: 'urn:li:digitalmediaAsset:C5',
          uploadMechanism: {
            'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': {
              uploadUrl: 'https://attacker.example/upload',
            },
          },
        },
      }),
  })
  await assert.rejects(
    hostile.prepareMedia!({
      token,
      account: organization,
      signal: AbortSignal.timeout(10_000),
      media: { info, bytes: Buffer.from('png!') },
    }),
    /unexpected media upload location/,
  )
})

test('X deletes posts through the documented route and treats a missing post as removed', async () => {
  const calls: string[] = []
  const { adapter } = xAdapter({
    fetch: async (input, init) => {
      calls.push(init?.method + ' ' + String(input))
      return String(input).endsWith('/19')
        ? Response.json({ data: { deleted: true } })
        : new Response(null, { status: 404 })
    },
  })
  const base = { token, account: mockAccount, payload: {} as never }
  const at = new Date().toISOString()
  await adapter.remove!({
    ...base,
    receipt: { id: '19', at, verification: 'provider-confirmed' },
  })
  await adapter.remove!({
    ...base,
    receipt: { id: '20', at, verification: 'provider-confirmed' },
  })
  assert.deepEqual(calls, [
    'DELETE https://api.x.com/2/tweets/19',
    'DELETE https://api.x.com/2/tweets/20',
  ])
})

test('publishing owns the approved, scheduled and published editorial statuses', () => {
  const published = [{ status: 'published' as const }]
  assert.equal(
    publishingEditorialStatus({ status: 'approved', publications: [], pendingJobs: 1 })
      .status,
    'scheduled',
  )
  assert.equal(
    publishingEditorialStatus({
      status: 'scheduled',
      publications: published,
      pendingJobs: 1,
    }).status,
    'published',
  )
  assert.equal(
    publishingEditorialStatus({ status: 'scheduled', publications: [], pendingJobs: 0 })
      .status,
    'approved',
  )
  ;(['draft', 'in-review', 'archived'] as const).forEach((status) =>
    assert.equal(
      publishingEditorialStatus({ status, publications: published, pendingJobs: 1 })
        .status,
      status,
    ),
  )
})

test('a scheduled job marks its post scheduled and cancelling it returns the post to approved', async (t) => {
  const result = await fixture({ t, publish: async () => assert.fail('Must not send') })
  const queue = publishingQueue({ project: result.project, adapters: result.adapters })
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: {
      ...result.selection,
      scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
    },
  })
  const { job } = queue.submit({ preview })
  const status = async () =>
    (await loadContent({ project: result.project, id: result.entry.id })).entry.metadata
      .status
  await syncEditorialStatus({ project: result.project, contentId: result.entry.id })
  assert.equal(await status(), 'scheduled')
  queue.cancel({ id: job.id })
  await syncEditorialStatus({ project: result.project, contentId: result.entry.id })
  assert.equal(await status(), 'approved')
})

test('the scheduler peek finds due scheduled posts per checkout without sending them', async (t) => {
  const result = await fixture({ t, publish: async () => assert.fail('Must not send') })
  const queue = publishingQueue({ project: result.project, adapters: result.adapters })
  const scheduledAt = new Date(Date.now() + 3_600_000)
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: { ...result.selection, scheduledAt: scheduledAt.toISOString() },
  })
  const { job } = queue.submit({ preview })
  const mine = (now: Date) =>
    peekPublishingSchedule({ now }).checkouts.find(
      (item) => item.checkout === result.project.repositoryRoot,
    )
  assert.deepEqual(mine(new Date()), {
    checkout: result.project.repositoryRoot,
    due: false,
    nextAt: scheduledAt.toISOString(),
  })
  assert.equal(mine(new Date(scheduledAt.getTime() + 1_000))?.due, true)
  queue.cancel({ id: job.id })
  assert.equal(mine(new Date(scheduledAt.getTime() + 1_000)), undefined)
  assert.deepEqual(
    peekPublishingSchedule({ databasePath: join(result.root, '..', 'missing.sqlite') }),
    { checkouts: [] },
  )
})

test("the catalog lists only one post's jobs when asked for its content id", async (t) => {
  const result = await fixture({ t, publish: async () => assert.fail('Must not send') })
  const queue = publishingQueue({ project: result.project, adapters: result.adapters })
  const { preview } = await publishingPreview({
    project: result.project,
    adapter: result.adapter,
    selection: {
      ...result.selection,
      scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
    },
  })
  queue.submit({ preview })
  const catalog = (contentId: string) =>
    publishingRequest({
      root: result.root,
      request: { operation: 'catalog', projectId: result.project.projectId, contentId },
    }) as Promise<{ jobs: { contentId: string }[] }>
  assert.deepEqual(
    (await catalog(result.entry.id)).jobs.map((job) => job.contentId),
    [result.entry.id],
  )
  assert.deepEqual((await catalog('another-post')).jobs, [])
})

test('a portfolio website links by its local folder, replaces the previous one and needs publishing.json', async (t) => {
  const result = await fixture({ t })
  const site = async (name: string, manifest?: unknown) => {
    const path = join(result.root, '..', name + '-' + Date.now())
    await mkdir(path, { recursive: true })
    t.after(() => rm(path, { recursive: true, force: true }))
    if (manifest) await writeFile(join(path, 'publishing.json'), JSON.stringify(manifest))
    return path
  }
  const manifest = {
    siteUrl: 'https://www.example.com',
    branch: 'main',
    contentRoot: 'content',
    collections: { posts: { route: '/blog', types: ['article'] } },
  }
  const first = await site('portfolio', manifest)
  const link = (path: string, describe?: boolean) =>
    publishingRequest({
      root: result.root,
      request: { operation: 'connect-portfolio', path },
      trusted: true,
      describe,
    })

  await assert.rejects(
    publishingRequest({
      root: result.root,
      request: { operation: 'connect-portfolio', path: first },
    }),
    /desktop window/,
  )
  await assert.rejects(link(await site('no-manifest')), /publishing\.json/)
  await assert.rejects(link('relative/folder'), /full path/)

  const confirmation = (await link(first, true)) as {
    confirmation: { title: string; detail: string }
  }
  assert.match(confirmation.confirmation.title, /portfolio/i)
  assert.match(confirmation.confirmation.detail, /https:\/\/www\.example\.com/)

  type Linked = {
    account: {
      id: string
      destination: string
      mode?: string
      path?: string
      profileUrl?: string
      displayName: string
      collections?: { id: string; route: string; types: string[] }[]
    }
  }
  const linked = (await link(first)) as Linked
  assert.equal(linked.account.destination, 'portfolio')
  assert.equal(linked.account.mode, 'local')
  assert.equal(linked.account.path, first)
  assert.equal(linked.account.displayName, 'www.example.com')
  assert.equal(linked.account.profileUrl, 'https://www.example.com')
  assert.deepEqual(linked.account.collections, [
    { id: 'posts', route: '/blog', types: ['article'] },
  ])
  assert.equal(((await link(first)) as Linked).account.id, linked.account.id)

  const second = await site('portfolio-next', {
    ...manifest,
    siteUrl: 'https://next.example.com',
  })
  const replaced = (await link(second)) as Linked
  assert.notEqual(replaced.account.id, linked.account.id)
  const catalog = (await publishingRequest({
    root: result.root,
    request: { operation: 'catalog' },
  })) as { accounts: { destination: string; connected: boolean; path?: string }[] }
  assert.deepEqual(
    catalog.accounts
      .filter((item) => item.destination === 'portfolio' && item.connected)
      .map((item) => item.path),
    [second],
  )
})

test('computer-use social accounts connect by username and disconnect without an API adapter', async (t) => {
  const result = await fixture({ t })
  const request = {
    operation: 'connect-browser',
    destination: 'youtube',
    username: '@jeremytenjo',
    profileUrl: 'https://youtube.com/@jeremytenjo',
    ownership: 'personal',
  }
  const confirmation = (await publishingRequest({
    root: result.root,
    request,
    trusted: true,
    describe: true,
  })) as { confirmation: { title: string; detail: string } }
  assert.match(confirmation.confirmation.title, /computer use/i)
  assert.match(confirmation.confirmation.detail, /@jeremytenjo/)

  const connected = (await publishingRequest({
    root: result.root,
    request,
    trusted: true,
  })) as {
    account: {
      id: string
      destination: string
      username?: string
      profileUrl?: string
      mode?: string
      connected: boolean
    }
  }
  assert.equal(connected.account.destination, 'youtube')
  assert.equal(connected.account.username, 'jeremytenjo')
  assert.equal(connected.account.profileUrl, 'https://youtube.com/@jeremytenjo')
  assert.equal(connected.account.mode, 'browser')
  assert.equal(connected.account.connected, true)

  const disconnectConfirmation = (await publishingRequest({
    root: result.root,
    request: { operation: 'disconnect', accountId: connected.account.id },
    trusted: true,
    describe: true,
  })) as { confirmation: { title: string; detail: string } }
  assert.match(disconnectConfirmation.confirmation.detail, /youtube/)

  const disconnected = (await publishingRequest({
    root: result.root,
    request: { operation: 'disconnect', accountId: connected.account.id },
    trusted: true,
  })) as { disconnected: boolean }
  assert.equal(disconnected.disconnected, true)
})
