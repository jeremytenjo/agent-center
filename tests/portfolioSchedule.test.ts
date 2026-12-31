import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import {
  loadContent,
  mutateContent,
} from '../src/modules/content/core/content/contentIndex/contentIndex'
import { addScheduledSends } from '../src/modules/content/core/publishing/postSchedule/postSchedule'
import { setPublishesHere } from '../src/modules/content/core/publishing/publishingPublisher/publishingPublisher'
import { autoSchedulePublishingPlan } from '../src/modules/content/core/publishing/autoSchedulePlan/autoSchedulePlan'
import { publishingAccounts } from '../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'
import {
  peekPortfolioSchedules,
  readPortfolioSchedule,
  schedulePortfolioPublishes,
} from '../src/modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { writePublishingPreferences } from '../src/modules/content/core/publishing/publishingPreferences/publishingPreferences'
import { publishingRequest } from '../src/modules/content/core/publishing/publishingRequest/publishingRequest'
import { runDuePortfolioPublishes } from '../src/modules/content/server/portfolioRuns/portfolioRuns'
import { publishingRequestSchema } from '../src/schemas/publishing.schema'
import { POST_VIDEO_REQUIRED } from '../src/modules/content/core/publishing/postVideo/postVideo'
import { addPostVideo } from './helpers/postVideo'

const inMinutes = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000).toISOString()

async function fixture(props: { t: TestContext; video?: boolean }) {
  const root = await mkdtemp(join(tmpdir(), 'agent-portfolio-schedule-'))
  props.t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  const created = await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      // A draft: confirming its schedule approves it.
      fields: { title: 'Faster builds', status: 'draft', type: 'article' },
      body: 'Builds are twice as fast.\n',
    },
  })
  assert.ok('entry' in created && created.entry)
  if (props.video !== false) await addPostVideo({ project, id: created.entry.id })
  const site = join(root, 'site')
  await mkdir(site)
  const { account } = publishingAccounts({ project }).connectPortfolio({
    site: { path: site, siteUrl: 'https://example.com', collections: [] },
  })
  return { root, project, contentId: created.entry.id, accountId: account.id, site }
}

test('a batch schedules a portfolio publish without a preview and moves the draft to scheduled', async (t) => {
  const result = await fixture({ t })
  const request = {
    operation: 'authorize-batch',
    selections: [
      {
        selection: {
          projectId: result.project.projectId,
          contentId: result.contentId,
          destination: 'portfolio',
          accountId: result.accountId,
          scheduledAt: inMinutes(60),
          timeZone: 'UTC',
        },
      },
    ],
  }
  await assert.rejects(publishingRequest({ root: result.root, request }), /desktop/)

  const described = await publishingRequest({
    root: result.root,
    request,
    trusted: true,
    describe: true,
  })
  assert.ok('confirmation' in described && described.confirmation)
  assert.equal(described.confirmation.title, 'Schedule 1 post?')
  assert.match(described.confirmation.detail, /Portfolio · example\.com · Faster builds/)
  assert.match(described.confirmation.detail, /Content Agent writes it/)

  await publishingRequest({ root: result.root, request, trusted: true })
  const { items } = await readPortfolioSchedule({
    repositoryRoot: result.project.repositoryRoot,
  })
  assert.deepEqual(
    items.map((item) => item.status),
    ['scheduled'],
  )
  const { entry } = await loadContent({ project: result.project, id: result.contentId })
  assert.equal(entry.metadata.status, 'scheduled')

  // A past time is refused before anything is written.
  await assert.rejects(
    publishingRequest({
      root: result.root,
      trusted: true,
      request: {
        ...request,
        selections: [
          {
            selection: {
              ...request.selections[0]!.selection,
              scheduledAt: inMinutes(-5),
            },
          },
        ],
      },
    }),
    /choose a time that has not passed/,
  )
})

test('a due portfolio publish starts the post agent once; a missed one is reported', async (t) => {
  const result = await fixture({ t })
  const repositoryRoot = result.project.repositoryRoot
  const now = new Date()
  await schedulePortfolioPublishes({
    repositoryRoot,
    items: [
      {
        contentId: result.contentId,
        accountId: result.accountId,
        scheduledAt: new Date(now.getTime() - 60_000).toISOString(),
      },
    ],
  })
  const sent: { conversationId: string; message: string }[] = []
  const conversationRunner = {
    send: async (props: { conversationId: string; message: string }) => {
      sent.push(props)
      return undefined as never
    },
  }
  const first = await runDuePortfolioPublishes({
    root: result.root,
    project: result.project,
    conversationRunner,
    now,
  })
  assert.equal(first.started.length, 1)
  assert.ok(first.started[0]!.conversationId)
  assert.equal(sent.length, 1)
  // A conversation the schedule starts is listed under Scheduled.
  const { getAgentConversation } =
    await import('../src/core/agents/agentConversations/agentConversations')
  const started = await getAgentConversation({
    root: result.root,
    id: first.started[0]!.conversationId!,
  })
  assert.deepEqual(started.subject, {
    kind: 'post',
    contentId: result.contentId,
    scheduled: true,
  })
  assert.match(sent[0]!.message, new RegExp(result.site.replace(/[/.]/g, '\\$&')))
  assert.match(sent[0]!.message, /scheduled this publish/)
  assert.doesNotMatch(sent[0]!.message, /computer use/)

  // Claimed once: a second run starts nothing.
  const second = await runDuePortfolioPublishes({
    root: result.root,
    project: result.project,
    conversationRunner,
    now,
  })
  assert.equal(second.started.length, 0)
  const { items } = await readPortfolioSchedule({ repositoryRoot })
  assert.equal(items[0]!.status, 'started')
  assert.equal(items[0]!.conversationId, first.started[0]!.conversationId)

  // One that was due longer ago than the run window never starts.
  await schedulePortfolioPublishes({
    repositoryRoot,
    items: [
      {
        contentId: result.contentId,
        accountId: result.accountId,
        scheduledAt: new Date(now.getTime() - 60 * 60_000).toISOString(),
      },
    ],
  })
  const late = await runDuePortfolioPublishes({
    root: result.root,
    project: result.project,
    conversationRunner,
    now,
  })
  assert.equal(late.started.length, 0)
  const after = await readPortfolioSchedule({ repositoryRoot })
  assert.match(after.items.at(-1)!.error ?? '', /not running at the scheduled time/)
  assert.equal(sent.length, 1)
})

test('a due publish of a post without a video fails instead of posting text only', async (t) => {
  const result = await fixture({ t, video: false })
  const repositoryRoot = result.project.repositoryRoot
  const now = new Date()
  await schedulePortfolioPublishes({
    repositoryRoot,
    items: [
      {
        contentId: result.contentId,
        accountId: result.accountId,
        scheduledAt: new Date(now.getTime() - 60_000).toISOString(),
      },
    ],
  })
  const sent: unknown[] = []
  const { started } = await runDuePortfolioPublishes({
    root: result.root,
    project: result.project,
    conversationRunner: {
      send: async (props) => {
        sent.push(props)
        return undefined as never
      },
    },
    now,
  })
  assert.deepEqual(
    started.map((item) => item.error),
    [POST_VIDEO_REQUIRED],
  )
  assert.equal(sent.length, 0)
  const { items } = await readPortfolioSchedule({ repositoryRoot })
  assert.equal(items[0]!.error, POST_VIDEO_REQUIRED)
})

test('cancelling a scheduled portfolio publish needs the desktop host', async (t) => {
  const result = await fixture({ t })
  const repositoryRoot = result.project.repositoryRoot
  const { scheduled } = await schedulePortfolioPublishes({
    repositoryRoot,
    items: [
      {
        contentId: result.contentId,
        accountId: result.accountId,
        scheduledAt: inMinutes(60),
      },
    ],
  })
  const request = { operation: 'cancel-portfolio', id: scheduled[0]!.id }
  await assert.rejects(publishingRequest({ root: result.root, request }), /desktop/)
  const described = await publishingRequest({
    root: result.root,
    request,
    trusted: true,
    describe: true,
  })
  assert.ok('confirmation' in described && described.confirmation)
  assert.match(described.confirmation.detail, /Faster builds/)
  await publishingRequest({ root: result.root, request, trusted: true })
  const { items } = await readPortfolioSchedule({ repositoryRoot })
  assert.equal(items[0]!.status, 'cancelled')
})

test('the scheduler peek reports due and next publishes once per checkout', async (t) => {
  const result = await fixture({ t })
  const repositoryRoot = result.project.repositoryRoot
  const nested = join(result.root, 'apps', 'web')
  await mkdir(nested, { recursive: true })
  const now = new Date()
  await schedulePortfolioPublishes({
    repositoryRoot,
    items: [
      {
        contentId: result.contentId,
        accountId: result.accountId,
        scheduledAt: new Date(now.getTime() + 3_600_000).toISOString(),
      },
    ],
  })
  const ahead = await peekPortfolioSchedules({ directories: [nested, result.root], now })
  assert.equal(ahead.projects.length, 1)
  assert.equal(ahead.projects[0]!.directory, result.root)
  assert.equal(ahead.projects[0]!.due, false)
  assert.ok(ahead.projects[0]!.nextAt)
  const later = await peekPortfolioSchedules({
    directories: [result.root],
    now: new Date(now.getTime() + 2 * 3_600_000),
  })
  assert.equal(later.projects[0]!.due, true)
  assert.ok(
    JSON.parse(
      await readFile(
        join(projectDataDirectory({ root: result.root }), 'portfolio-schedule.json'),
        'utf8',
      ),
    ),
  )
})

test('only portfolio and computer-use agent sends may leave out the preview fingerprint', () => {
  const selection = {
    contentId: 'post-one',
    destination: 'portfolio',
    accountId: '00000000-0000-4000-8000-000000000001',
    scheduledAt: '2027-01-04T09:00:00.000Z',
  }
  const parse = (value: object) =>
    publishingRequestSchema.safeParse({
      operation: 'authorize-batch',
      selections: [value],
    }).success
  assert.equal(parse({ selection }), true)
  assert.equal(
    parse({ selection: { ...selection, destination: 'x' }, agent: true }),
    true,
  )
  assert.equal(parse({ selection: { ...selection, destination: 'dev-to' } }), false)
})

test('automatic scheduling applies an agent plan without a confirmation and keeps what it cannot send', async (t) => {
  const result = await fixture({ t })
  const settings = await mkdtemp(join(tmpdir(), 'agent-publishing-settings-'))
  const previous = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = settings
  t.after(async () => {
    if (previous === undefined) delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
    else process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = previous
    await rm(settings, { recursive: true, force: true })
  })
  // Agents plan sends in the post's committed front matter `schedule`.
  const later = inMinutes(60)
  await addScheduledSends({
    project: result.project,
    contentId: result.contentId,
    sends: [
      { destination: 'portfolio', scheduledAt: later },
      // Names an account this project does not publish to: it cannot be sent.
      {
        destination: 'portfolio',
        account: 'portfolio:@someone-else',
        scheduledAt: inMinutes(90),
      },
    ],
  })
  const planned = async () => {
    const response = await publishingRequest({
      root: result.root,
      request: { operation: 'plan' },
    })
    assert.ok('plan' in response)
    return response.plan.items
  }

  // Off: nothing is scheduled and the plan waits for the person.
  writePublishingPreferences({
    root: settings,
    preferences: { autoSchedulePlans: false },
  })
  assert.deepEqual(await autoSchedulePublishingPlan({ root: result.root }), {
    enabled: false,
    scheduled: 0,
    skipped: [],
  })
  assert.equal(
    (await readPortfolioSchedule({ repositoryRoot: result.project.repositoryRoot })).items
      .length,
    0,
  )

  writePublishingPreferences({ root: settings, preferences: { autoSchedulePlans: true } })
  // Only the Mac chosen to publish the project schedules its posts.
  setPublishesHere({ repositoryRoot: result.project.repositoryRoot, enabled: false })
  assert.equal((await autoSchedulePublishingPlan({ root: result.root })).enabled, false)
  setPublishesHere({ repositoryRoot: result.project.repositoryRoot, enabled: true })

  const applied = await autoSchedulePublishingPlan({ root: result.root })
  assert.equal(applied.scheduled, 1)
  assert.equal(applied.skipped.length, 1)
  const { items } = await readPortfolioSchedule({
    repositoryRoot: result.project.repositoryRoot,
  })
  assert.deepEqual(
    items.map((item) => [item.contentId, item.status]),
    [[result.contentId, 'scheduled']],
  )
  const { entry } = await loadContent({ project: result.project, id: result.contentId })
  assert.equal(entry.metadata.status, 'scheduled')
  // The send queued here left the plan; the one it could not send stays.
  assert.deepEqual(
    (await planned()).map((item) => item.account),
    ['portfolio:@someone-else'],
  )
})

test('already-published destinations are rejected when scheduling and skipped if a stale run becomes due', async (t) => {
  const result = await fixture({ t })
  const repositoryRoot = result.project.repositoryRoot
  const { entry } = await loadContent({ project: result.project, id: result.contentId })
  const dueAt = new Date(Date.now() - 60_000).toISOString()
  await mutateContent({
    project: result.project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token!,
      fields: {
        status: 'published',
        publications: [
          {
            destination: 'portfolio',
            status: 'published',
            publishedAt: new Date(Date.now() - 3_600_000).toISOString(),
            url: 'https://example.com/build-log/faster-builds',
            verification: 'verified',
          },
        ],
        schedule: [{ destination: 'portfolio', scheduledAt: dueAt }],
      },
    },
  })

  // Trying to schedule the already-published destination again is rejected.
  await assert.rejects(
    publishingRequest({
      root: result.root,
      trusted: true,
      request: {
        operation: 'authorize-batch',
        selections: [
          {
            selection: {
              projectId: result.project.projectId,
              contentId: result.contentId,
              destination: 'portfolio',
              accountId: result.accountId,
              scheduledAt: inMinutes(60),
              timeZone: 'UTC',
            },
          },
        ],
      },
    }),
    /already published to this destination/,
  )

  // A stale local portfolio-schedule item is cancelled and never messages the Content Agent.
  await schedulePortfolioPublishes({
    repositoryRoot,
    items: [
      {
        contentId: result.contentId,
        accountId: result.accountId,
        scheduledAt: dueAt,
      },
    ],
  })
  const sent: { conversationId: string; message: string }[] = []
  const run = await runDuePortfolioPublishes({
    root: result.root,
    project: result.project,
    conversationRunner: {
      send: async (props: { conversationId: string; message: string }) => {
        sent.push(props)
        return undefined as never
      },
    },
  })
  assert.equal(run.started.length, 0)
  assert.equal(sent.length, 0)
  const { items } = await readPortfolioSchedule({ repositoryRoot })
  assert.equal(items[0]!.status, 'cancelled')
  const updated = await loadContent({ project: result.project, id: result.contentId })
  assert.deepEqual(updated.entry.metadata.schedule, [])
})
