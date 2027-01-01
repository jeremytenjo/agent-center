import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { autoSchedulePublishingPlan } from '../src/modules/content/core/publishing/autoSchedulePlan/autoSchedulePlan'
import { defaultPublishingRegistry } from '../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'
import { plannedSends } from '../src/modules/content/core/publishing/plannedSends/plannedSends'
import { readPortfolioSchedule } from '../src/modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { publishingAccounts } from '../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'
import { MP4_BYTES } from './helpers/postVideo'
import { runDuePortfolioPublishes } from '../src/modules/content/server/portfolioRuns/portfolioRuns'

test('defaultPublishingRegistry has no X API adapter', () => {
  assert.equal(defaultPublishingRegistry.get('x'), undefined)
})

test('plannedSends resolves browser-mode X accounts without an API adapter', () => {
  const future = new Date(Date.now() + 3_600_000).toISOString()
  const { sends } = plannedSends({
    projectId: 'proj-1',
    items: [
      {
        contentId: '11111111-1111-4111-8111-111111111111',
        destination: 'x',
        account: 'x:@jeremy_tenjo',
        scheduledAt: future,
        timeZone: 'America/Toronto',
      },
    ],
    catalog: {
      destinations: [],
      accounts: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          destination: 'x',
          connected: true,
          displayName: '@jeremy_tenjo',
          username: 'jeremy_tenjo',
          mode: 'browser',
        },
      ],
    },
    posts: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        title: 'Clickable option checklists',
        media: [{ name: 'demo.mp4' }],
      },
    ],
    chosen: {},
    options: () => ({}),
  })
  assert.equal(sends.length, 1)
  assert.equal(sends[0]!.problem, undefined)
  assert.equal(sends[0]!.destinationLabel, 'Twitter (X)')
  assert.equal(sends[0]!.selection?.destination, 'x')
  assert.equal(sends[0]!.selection?.accountId, '22222222-2222-4222-8222-222222222222')
})

test('due browser-mode X schedule wakes up the Content Agent with computer-use instructions', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-browser-sched-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, '.git'), { recursive: true })
  const postDir = join(root, 'content', 'posts', '2026-12-28-demo')
  await mkdir(postDir, { recursive: true })
  const contentId = '33333333-3333-4333-8333-333333333333'
  // A whole minute a day ahead, so auto-scheduling never sees a passed time.
  const scheduledAt = new Date(
    Math.ceil((Date.now() + 86_400_000) / 60_000) * 60_000,
  ).toISOString()
  await writeFile(
    join(postDir, 'index.md'),
    [
      '---',
      'title: Demo post',
      'type: development-update',
      'status: scheduled',
      `id: ${contentId}`,
      'schemaVersion: 1',
      'createdAt: 2026-12-28T12:00:00.000Z',
      'updatedAt: 2026-12-28T12:00:00.000Z',
      'description: Short demo post.',
      'tags:',
      '  - agent-center',
      'media:',
      '  - path: demo.mp4',
      '    alt: A demo with fictional data',
      'schedule:',
      '  - destination: x',
      '    account: x:@jeremy_tenjo',
      `    scheduledAt: ${scheduledAt}`,
      '    timeZone: America/Toronto',
      '---',
      'Body text here.',
      '',
    ].join('\n'),
  )

  await writeFile(join(postDir, 'demo.mp4'), MP4_BYTES)

  const { project } = await resolveActivityProject({ root })
  const { account } = publishingAccounts({ project }).connectBrowser({
    destination: 'x',
    username: '@jeremy_tenjo',
    ownership: 'project',
  })

  const settings = await mkdtemp(join(tmpdir(), 'agent-center-browser-settings-'))
  const previousSettings = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = settings
  t.after(async () => {
    if (previousSettings === undefined)
      delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
    else process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = previousSettings
    await rm(settings, { recursive: true, force: true })
  })

  const auto = await autoSchedulePublishingPlan({ root })
  assert.equal(auto.enabled, true)
  assert.equal(auto.scheduled, 1)
  assert.deepEqual(auto.skipped, [])

  const queued = await readPortfolioSchedule({ repositoryRoot: root })
  assert.equal(queued.items.length, 1)
  assert.equal(queued.items[0]!.destination, 'x')
  assert.equal(queued.items[0]!.accountId, account.id)
  assert.equal(queued.items[0]!.status, 'scheduled')

  // Linked in the project's settings after the post was scheduled: the run
  // still reads it when it starts.
  publishingAccounts({ project }).connectBrowser({
    destination: 'dev-to',
    username: '@writer',
    ownership: 'project',
  })

  const sent: { conversationId: string; message: string }[] = []
  const { started } = await runDuePortfolioPublishes({
    root,
    project,
    conversationRunner: {
      send: async (input) => {
        sent.push(input)
        return { jobId: 'job-1' } as never
      },
    },
    now: new Date(Date.parse(scheduledAt) + 60_000),
  })

  assert.equal(started.length, 1)
  assert.equal(started[0]!.error, undefined)
  assert.equal(sent.length, 1)
  assert.match(sent[0]!.message, /using computer use/)
  assert.match(sent[0]!.message, /- x: @jeremy_tenjo/)
  assert.match(sent[0]!.message, /- dev-to: @writer/)
  assert.match(sent[0]!.message, /scheduled this publish/)

  const after = await readPortfolioSchedule({ repositoryRoot: root })
  assert.equal(after.items[0]!.status, 'started')
  assert.equal(after.items[0]!.destination, 'x')
})
