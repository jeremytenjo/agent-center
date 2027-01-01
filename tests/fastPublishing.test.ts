import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Readable } from 'node:stream'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { parseArgs } from '../src/cli/parseArgs/parseArgs'
import { runConnectKeyCommand } from '../src/modules/content/cli/connectKeyCommand/connectKeyCommand'
import { plannedSends } from '../src/modules/content/core/publishing/plannedSends/plannedSends'
import { publishRunAccounts } from '../src/modules/content/core/publishing/publishRunAccounts/publishRunAccounts'
import { readPortfolioSchedule } from '../src/modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { publishingQueue } from '../src/modules/content/core/publishing/publishingQueue/publishingQueue'
import { publishingPreview } from '../src/modules/content/core/publishing/publishingPreview/publishingPreview'
import { PublishingFailure } from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import { runGitOrThrow } from '../src/core/git/runGit/runGit'
import { blueskyAdapter } from '../src/modules/content/core/publishing/publishingAdapters/bluesky/bluesky'
import { devToAdapter } from '../src/modules/content/core/publishing/publishingAdapters/devTo/devTo'
import { publishingAccounts } from '../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'
import { readPortfolioSite } from '../src/modules/content/core/publishing/portfolioSite/portfolioSite'
import { publishPortfolioBatch } from '../src/modules/content/core/publishing/publishPortfolioBatch/publishPortfolioBatch'
import {
  publishLockHolder,
  releasePublishLock,
  takePublishLock,
} from '../src/modules/content/core/publishing/publishLock/publishLock'
import {
  loadContent,
  mutateContent,
} from '../src/modules/content/core/content/contentIndex/contentIndex'
import { publishingRequestSchema } from '../src/schemas/publishing.schema'
import type {
  PublishingAccount,
  PublishingPayload,
} from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

test('Bluesky API adapter validates and uploads video via ATProto video service', async () => {
  const calls: string[] = []
  let createdRecord: Record<string, unknown> | undefined
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith('/xrpc/com.atproto.server.createSession'))
      return json({
        did: 'did:plc:abcdefghijklmnopqrstuvwx',
        handle: 'ada.bsky.social',
        accessJwt: 'jwt-1234567890abcdef',
      })
    if (url.includes('/xrpc/com.atproto.server.getServiceAuth'))
      return json({ token: 'service-jwt-12345678' })
    if (url.includes('/xrpc/app.bsky.video.uploadVideo'))
      return json({ jobStatus: { jobId: 'job-1', state: 'JOB_STATE_PROCESSING' } })
    if (url.includes('/xrpc/app.bsky.video.getJobStatus'))
      return json({
        jobStatus: {
          jobId: 'job-1',
          state: 'JOB_STATE_COMPLETED',
          blob: { $type: 'blob', ref: { $link: 'bafyvideo' }, mimeType: 'video/mp4' },
        },
      })
    if (url.endsWith('/xrpc/com.atproto.repo.createRecord')) {
      createdRecord = JSON.parse(String(init?.body)) as Record<string, unknown>
      return json({
        uri: 'at://did:plc:abcdefghijklmnopqrstuvwx/app.bsky.feed.post/vid1',
        cid: 'bafyreivid12345',
      })
    }
    throw new Error('Unexpected fetch: ' + url)
  }) as typeof globalThis.fetch

  const { adapter } = blueskyAdapter({ fetch, pollMs: 1 })
  assert.ok(adapter.capabilities.includes('video'))
  const account: PublishingAccount = {
    id: 'acct-1',
    destination: 'bluesky',
    externalId: 'did:plc:abcdefghijklmnopqrstuvwx',
    displayName: '@ada.bsky.social',
    username: 'ada.bsky.social',
    permissions: [],
    capabilities: adapter.capabilities,
    checkedAt: Date.now(),
    connected: true,
  }
  const payload: PublishingPayload = {
    projectId: 'p1',
    contentId: 'c1',
    revision: 'rev1',
    destination: 'bluesky',
    adapterVersion: 1,
    accountId: account.id,
    title: 'Video post',
    text: ['Shipped direct video publishing!'],
    media: [{ name: 'demo.mp4', fingerprint: 'abc', size: 1024, alt: 'Demo clip' }],
    options: {},
  }
  const validated = await adapter.validate({
    payload,
    account,
    project: {} as never,
    source: { path: 'content/posts/demo', milestones: [] },
  })
  assert.deepEqual(validated.errors, [])

  const { receipt } = await adapter.publish!({
    payload,
    account,
    token: 'app-password-token',
    part: 0,
    previous: [],
    media: [{ info: payload.media[0]!, bytes: Buffer.from('mp4-bytes') }],
  })
  assert.equal(
    receipt.url,
    'https://bsky.app/profile/did:plc:abcdefghijklmnopqrstuvwx/post/vid1',
  )
  assert.equal(
    ((createdRecord?.record as Record<string, unknown>)?.embed as Record<string, unknown>)
      ?.$type,
    'app.bsky.embed.video',
  )
  assert.ok(calls.some((url) => url.includes('app.bsky.video.uploadVideo')))
  assert.ok(calls.some((url) => url.includes('app.bsky.video.getJobStatus')))
})

test('DEV adapter embeds hosted videoUrl option and connect-key accepts optional target', async () => {
  const parsed = publishingRequestSchema.safeParse({
    operation: 'connect-key',
    destination: 'bluesky',
    target: 'ada.bsky.social',
    secret: 'abcd-efgh-ijkl-mnop',
    ownership: 'personal',
  })
  assert.equal(parsed.success, true)

  let postedBody: Record<string, unknown> | undefined
  const fetch = (async (_input: string | URL, init?: RequestInit) => {
    postedBody = JSON.parse(String(init?.body)) as Record<string, unknown>
    return json({ id: 99, url: 'https://dev.to/ada/fast-publishing' })
  }) as typeof globalThis.fetch
  const { adapter } = devToAdapter({ fetch })
  const { receipt } = await adapter.publish!({
    payload: {
      projectId: 'p1',
      contentId: 'c1',
      revision: 'rev1',
      destination: 'dev-to',
      adapterVersion: 1,
      title: 'Fast publishing',
      text: ['Direct APIs cut batch time from 62 minutes to seconds.'],
      media: [],
      options: { videoUrl: 'https://media.example.com/clip.mp4' },
    },
    account: {} as PublishingAccount,
    token: 'dev-api-key',
    part: 0,
    previous: [],
    media: [],
  })
  assert.equal(receipt.url, 'https://dev.to/ada/fast-publishing')
  assert.match(
    String((postedBody?.article as Record<string, unknown>)?.body_markdown),
    /https:\/\/media\.example\.com\/clip\.mp4/,
  )
})

test('connecting an API account upgrades a matching browser account in place and preserves project selection', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ac-upgrade-api-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await runGitOrThrow({ root, args: ['init'], isolateEnv: true })
  const { project } = await resolveActivityProject({ root })
  const accounts = publishingAccounts({
    project,
    readCredential: async () => ({ credential: { accessToken: 'dev-secret-key' } }),
  })
  const browser = accounts.connectBrowser({
    destination: 'dev-to',
    username: 'ada',
    ownership: 'personal',
  }).account
  accounts.selectForProject({ id: browser.id })

  const fetch = (async () =>
    json({ id: 42, username: 'ada', name: 'Ada Lovelace' })) as typeof globalThis.fetch
  const upgraded = (
    await accounts.connect({
      adapter: devToAdapter({ fetch }).adapter,
      project,
      reference: 'key-test',
      ownership: 'personal',
    })
  ).account

  assert.equal(upgraded.id, browser.id)
  assert.equal(upgraded.mode, 'api')
  assert.equal(upgraded.externalId, '42')
  const listed = accounts.list().accounts.filter((item) => item.destination === 'dev-to')
  assert.equal(listed.length, 1)
  assert.equal(listed[0]!.mode, 'api')
})

test('publishPortfolioBatch commits multiple due posts in one commit and resource locks are independent', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ac-batch-project-'))
  const siteRoot = await mkdtemp(join(tmpdir(), 'ac-batch-site-'))
  t.after(() =>
    Promise.all([
      rm(root, { recursive: true, force: true }),
      rm(siteRoot, { recursive: true, force: true }),
    ]),
  )
  await runGitOrThrow({ root, args: ['init'], isolateEnv: true })
  await runGitOrThrow({ root: siteRoot, args: ['init'], isolateEnv: true })
  await runGitOrThrow({
    root: siteRoot,
    args: ['config', 'user.email', 'test@example.com'],
    isolateEnv: true,
  })
  await runGitOrThrow({
    root: siteRoot,
    args: ['config', 'user.name', 'Test'],
    isolateEnv: true,
  })
  await writeFile(
    join(siteRoot, 'publishing.json'),
    JSON.stringify({
      siteUrl: 'https://example.com',
      branch: 'main',
      contentRoot: 'content',
      author: 'ada',
      collections: {
        changelogs: { route: '/changelogs', types: ['changelog', 'update'] },
      },
    }),
  )
  await runGitOrThrow({
    root: siteRoot,
    args: ['add', 'publishing.json'],
    isolateEnv: true,
  })
  await runGitOrThrow({
    root: siteRoot,
    args: ['commit', '-m', 'init'],
    isolateEnv: true,
  })

  const { site } = await readPortfolioSite({ path: siteRoot })
  assert.equal(site.directPublish, true)

  const { project } = await resolveActivityProject({ root })
  const makePost = async (title: string) => {
    const created = await mutateContent({
      project,
      request: {
        action: 'create',
        category: 'posts',
        fields: { type: 'update', title, status: 'scheduled' },
        body: `Shipped ${title}.`,
      },
    })
    if (!('entry' in created)) throw new Error('Expected created post entry.')
    return created.entry
  }
  const first = await makePost('First batched post')
  const second = await makePost('Second batched post')
  const scheduledAt = '2027-01-01T14:00:00.000Z'

  const accountId = randomUUID()
  const result = await publishPortfolioBatch({
    project,
    site,
    skipPush: true,
    posts: [
      { itemId: randomUUID(), contentId: first.metadata.id, scheduledAt, accountId },
      { itemId: randomUUID(), contentId: second.metadata.id, scheduledAt, accountId },
    ],
  })
  assert.equal(result.published.length, 2)
  const commitCount = await runGitOrThrow({
    root: siteRoot,
    args: ['rev-list', '--count', 'HEAD'],
    isolateEnv: true,
  })
  // Initial commit + 1 batched commit for BOTH posts.
  assert.equal(commitCount, '2')
  const firstSlug = result.published[0]!.url.split('/').pop()!
  const mdx = await readFile(
    join(siteRoot, 'content', 'changelogs', firstSlug, 'index.mdx'),
    'utf8',
  )
  assert.match(mdx, /title: First batched post/)

  // Scoped locks are independent of each other.
  await takePublishLock({
    scope: 'portfolio:' + siteRoot,
    root,
    conversationId: 'direct:test-1',
    contentId: first.metadata.id,
    startedAt: new Date().toISOString(),
  })
  assert.ok((await publishLockHolder({ scope: 'portfolio:' + siteRoot })).holder)
  assert.equal((await publishLockHolder({ scope: 'browser' })).holder, null)
  await releasePublishLock({
    scope: 'portfolio:' + siteRoot,
    conversationId: 'direct:test-1',
  })
  assert.equal((await publishLockHolder({ scope: 'portfolio:' + siteRoot })).holder, null)
})

test('runConnectKeyCommand validates required flags and rejects missing stdin secret', async () => {
  await assert.rejects(
    () =>
      runConnectKeyCommand({
        root: process.cwd(),
        args: parseArgs({ argv: ['content', 'connect-key'] }),
      }),
    /--destination/,
  )
  await assert.rejects(
    () =>
      runConnectKeyCommand({
        root: process.cwd(),
        args: parseArgs({
          argv: ['content', 'connect-key', '--destination', 'dev-to'],
        }),
        stdin: Readable.from(['']),
      }),
    /Provide the API key/,
  )
})

test('when both API and computer-use accounts exist, API is preferred first and failed API jobs fall back to computer use', async (t) => {
  const scheduledAt = new Date(Date.now() + 60 * 60_000).toISOString()
  const browserAccount: PublishingAccount = {
    id: randomUUID(),
    destination: 'bluesky',
    externalId: 'browser:jeremytenjo',
    displayName: '@jeremytenjo',
    username: 'jeremytenjo',
    mode: 'browser',
    permissions: ['browser'],
    capabilities: ['text', 'video', 'immediate'],
    checkedAt: Date.now(),
    connected: true,
  }
  const apiAccount: PublishingAccount = {
    id: randomUUID(),
    destination: 'bluesky',
    externalId: 'did:plc:abcdefghijklmnopqrstuvwx',
    displayName: '@jeremytenjo.bsky.social',
    username: 'jeremytenjo.bsky.social',
    mode: 'api',
    permissions: [],
    capabilities: ['text', 'video', 'immediate'],
    checkedAt: Date.now(),
    connected: true,
  }
  // 1. plannedSends picks API automatically when both API and computer use exist.
  const planned = plannedSends({
    projectId: 'p1',
    items: [{ contentId: 'post-1', destination: 'bluesky', scheduledAt }],
    catalog: {
      destinations: [
        { id: 'bluesky', label: 'Bluesky', api: true, capabilities: ['text', 'video'] },
      ],
      accounts: [browserAccount, apiAccount],
    },
    posts: [{ id: 'post-1', title: 'Demo', media: [{ name: 'clip.mp4' }] }],
    chosen: {},
    options: () => ({}),
  })
  assert.equal(planned.sends[0]!.problem, undefined)
  assert.equal(planned.sends[0]!.selection?.accountId, apiAccount.id)

  // 2. publishRunAccounts skips sweeping in browser Bluesky while API Bluesky is linked,
  //    but still includes it if explicitly queued as a fallback.
  const xAccount: PublishingAccount = {
    ...browserAccount,
    id: randomUUID(),
    destination: 'x',
    externalId: 'browser:jeremy_tenjo',
  }
  const withoutFallback = publishRunAccounts({
    queued: [xAccount],
    linked: [xAccount, browserAccount, apiAccount],
    publications: [],
    schedule: [],
    now: new Date(),
  })
  assert.deepEqual(
    withoutFallback.accounts.map((item) => item.id),
    [xAccount.id],
  )
  const withFallback = publishRunAccounts({
    queued: [browserAccount],
    linked: [browserAccount, apiAccount],
    publications: [],
    schedule: [],
    now: new Date(),
  })
  assert.deepEqual(
    withFallback.accounts.map((item) => item.id),
    [browserAccount.id],
  )

  // 3. A terminal API failure automatically queues the computer-use fallback.
  const root = await mkdtemp(join(tmpdir(), 'ac-api-fallback-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await runGitOrThrow({ root, args: ['init'], isolateEnv: true })
  const { project } = await resolveActivityProject({ root })
  const created = await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: { type: 'update', title: 'Fallback test', status: 'approved' },
      body: 'Testing automatic computer-use fallback.',
    },
  })
  if (!('entry' in created)) throw new Error('Expected created post entry.')
  const postDir = join(root, created.entry.path)
  await mkdir(postDir, { recursive: true })
  await writeFile(
    join(postDir, 'demo.mp4'),
    Buffer.from('00000018667479706d703432', 'hex'),
  )
  const reloaded = (await loadContent({ project, id: created.entry.id })).entry
  const updated = await mutateContent({
    project,
    request: {
      action: 'update',
      id: reloaded.id,
      expected: reloaded.token!,
      fields: {
        media: [{ path: 'demo.mp4', alt: 'Demo video' }],
      },
    },
  })
  if (!('entry' in updated)) throw new Error('Expected updated post entry.')

  const failingAdapter = {
    ...devToAdapter({
      fetch: (async () =>
        json({ id: 7, username: 'ada', name: 'Ada' })) as typeof globalThis.fetch,
    }).adapter,
    publish: async () => {
      throw new PublishingFailure('rejected', 'API rejected post.')
    },
  }
  const accounts = publishingAccounts({
    project,
    readCredential: async () => ({ credential: { accessToken: 'dev-secret-key' } }),
  })
  const devBrowser = accounts.connectBrowser({
    destination: 'dev-to',
    username: 'ada-browser',
    ownership: 'project',
  }).account
  const devApi = (
    await accounts.connect({
      adapter: failingAdapter,
      project,
      reference: 'key-fallback',
      ownership: 'project',
    })
  ).account

  const { preview } = await publishingPreview({
    project,
    selection: {
      contentId: updated.entry.metadata.id,
      destination: 'dev-to',
      accountId: devApi.id,
      media: [],
      options: {},
    },
    adapter: failingAdapter,
  })
  const queue = publishingQueue({
    project,
    adapters: new Map([['dev-to', failingAdapter]]),
    readCredential: async () => ({ credential: { accessToken: 'dev-secret-key' } }),
  })
  queue.submit({ preview })
  const processed = await queue.process()
  assert.equal(processed.processed, true)
  assert.ok('job' in processed && processed.job)
  assert.equal(processed.job.status, 'failed')
  assert.match(processed.job.diagnostic ?? '', /Queued computer-use fallback/)

  const schedule = await readPortfolioSchedule({ repositoryRoot: project.repositoryRoot })
  const queuedFallback = schedule.items.find(
    (item) =>
      item.contentId === updated.entry.metadata.id &&
      item.destination === 'dev-to' &&
      item.accountId === devBrowser.id &&
      item.status === 'scheduled',
  )
  assert.ok(queuedFallback, 'expected computer-use fallback to be scheduled')
})
