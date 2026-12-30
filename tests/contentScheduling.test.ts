import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { contentSchedulingSchema } from '../src/schemas/contentScheduling.schema'
import {
  readContentScheduling,
  setContentScheduling,
} from '../src/modules/content/core/scheduling/contentScheduling/contentScheduling'
import {
  dailyContentTiming,
  contentDayTimes,
} from '../src/modules/content/core/scheduling/dailyContentTiming/dailyContentTiming'
import {
  mutateDailyContentState,
  readDailyContentState,
} from '../src/modules/content/core/scheduling/dailyContentState/dailyContentState'
import {
  writePublishingPreferences,
  readPublishingPreferences,
} from '../src/modules/content/core/publishing/publishingPreferences/publishingPreferences'
import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import { isPhoneApiRequestAllowed } from '../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'

const settings = {
  enabled: true,
  postingTimes: ['09:00', '13:00', '17:00'],
  generationTime: '07:00',
  timeZone: 'America/Toronto',
}

test('project overrides are partial, beside nested config, reset to live defaults', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'daily-content-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'config'))
  await writeFile(join(root, 'config/agent-center.config.ts'), 'export default {}')
  const before = await readContentScheduling({ root })
  await setContentScheduling({ root, settings: { generationTime: '06:00' } })
  assert.deepEqual(
    JSON.parse(await readFile(join(root, 'config/content-scheduling.json'), 'utf8')),
    { generationTime: '06:00' },
  )
  const after = await readContentScheduling({ root })
  assert.equal(after.effective.generationTime, '06:00')
  assert.deepEqual(after.effective.postingTimes, before.defaults.postingTimes)
  await setContentScheduling({ root, settings: {} })
  assert.deepEqual((await readContentScheduling({ root })).effective, before.defaults)
  await writeFile(
    join(root, 'config/content-scheduling.json'),
    '{"timeZone":"not-a-zone"}',
  )
  await assert.rejects(readContentScheduling({ root }))
})

test('global defaults preserve old auto-scheduling preferences and project values win', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'daily-global-'))
  const project = await mkdtemp(join(tmpdir(), 'daily-project-'))
  t.after(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(project, { recursive: true, force: true })
  })
  const data = projectDataDirectory({ root })
  await mkdir(data, { recursive: true })
  await writeFile(
    join(data, 'publishing-preferences.json'),
    '{"autoSchedulePlans":false}',
  )
  assert.equal(readPublishingPreferences({ root }).preferences.autoSchedulePlans, false)
  assert.equal(readPublishingPreferences({ root }).preferences.daily.enabled, false)
  writePublishingPreferences({
    root,
    preferences: { autoSchedulePlans: false, daily: settings },
  })
  await writeFile(join(project, 'content-scheduling.json'), '{"generationTime":"06:00"}')
  const view = await readContentScheduling({ root: project, globalRoot: root })
  assert.equal(view.effective.enabled, true)
  assert.equal(view.effective.generationTime, '06:00')
  writePublishingPreferences({
    root,
    preferences: {
      autoSchedulePlans: false,
      daily: { ...settings, postingTimes: ['12:00'] },
    },
  })
  assert.deepEqual(
    (await readContentScheduling({ root: project, globalRoot: root })).effective
      .postingTimes,
    ['12:00'],
  )
})

test('daily timing catches up only for today and excludes past slots', () => {
  const timing = dailyContentTiming({ settings, now: new Date('2026-12-30T19:00:00Z') })
  assert.equal(timing.day, '2026-12-30')
  assert.equal(timing.due, true)
  assert.deepEqual(timing.slots, ['2026-12-30T22:00:00.000Z'])
  assert.equal(
    dailyContentTiming({
      settings,
      now: new Date('2026-12-30T19:00:00Z'),
      lastDay: timing.day,
    }).due,
    false,
  )
  assert.equal(
    dailyContentTiming({
      settings: { ...settings, enabled: false },
      now: new Date('2026-12-30T19:00:00Z'),
    }).due,
    false,
  )
})

test('posting times at or before the generation time publish the next day', () => {
  const evening = {
    ...settings,
    postingTimes: ['09:00', '13:00', '18:00', '22:00'],
    generationTime: '21:00',
  }
  const timing = dailyContentTiming({
    settings: evening,
    now: new Date('2026-12-31T02:05:00Z'),
  })
  assert.equal(timing.day, '2026-12-30')
  assert.equal(timing.due, true)
  assert.deepEqual(timing.slots, [
    '2026-12-31T03:00:00.000Z',
    '2026-12-31T14:00:00.000Z',
    '2026-12-31T18:00:00.000Z',
    '2026-12-31T23:00:00.000Z',
  ])
  assert.deepEqual(timing.perDay, { '2026-12-30': 1, '2026-12-31': 3 })
})

test('time zones handle spring gaps and fall overlaps deterministically', () => {
  const spring = contentDayTimes({ day: '2026-03-08', timeZone: settings.timeZone }).times
  assert.equal(spring.has('02:30'), false)
  assert.equal(spring.get('03:30'), '2026-03-08T07:30:00.000Z')
  const fall = contentDayTimes({ day: '2026-11-01', timeZone: settings.timeZone }).times
  assert.equal(fall.get('01:30'), '2026-11-01T05:30:00.000Z')
  assert.equal(
    contentSchedulingSchema.safeParse({ ...settings, postingTimes: ['09:00', '09:00'] })
      .success,
    false,
  )
})

test('concurrent daily claims survive reload without duplicates', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'daily-claims-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const claim = () =>
    mutateDailyContentState({
      root,
      mutate: (state) => {
        if (state.runs.some((run) => run.day === '2026-12-30')) return false
        state.runs.push({
          day: '2026-12-30',
          at: new Date().toISOString(),
          status: 'started',
          conversationIds: [],
        })
        return true
      },
    })
  const claims = await Promise.all([claim(), claim(), claim()])
  assert.equal(claims.filter((claim) => claim.result).length, 1)
  assert.equal((await readDailyContentState({ root })).state.runs.length, 1)
})

test('project override symlinks are refused and phones cannot trigger generation', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'daily-boundary-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'target.json'), '{}')
  await symlink(join(root, 'target.json'), join(root, 'content-scheduling.json'))
  await assert.rejects(readContentScheduling({ root }), /regular file/)
  assert.equal(
    isPhoneApiRequestAllowed({
      method: 'POST',
      pathname: '/api/content/generation/scheduled-runs',
    }).allowed,
    false,
  )
})

test('daily generation creates only remaining slots and starts each post conversation once', async (t) => {
  const { execFileSync } = await import('node:child_process')
  const { runDailyContent } =
    await import('../src/modules/content/server/dailyContentRuns/dailyContentRuns')
  const { resolveActivityProject } =
    await import('../src/core/activity/projectActivity/projectActivity')
  const { mutateContent } =
    await import('../src/modules/content/core/content/contentIndex/contentIndex')
  const root = await mkdtemp(join(tmpdir(), 'daily-generation-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  await writeFile(join(root, 'content-scheduling.json'), JSON.stringify(settings))
  const { project } = await resolveActivityProject({ root })
  await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: {
        title: 'Already planned',
        type: 'social',
        schedule: [{ destination: 'bluesky', scheduledAt: '2026-12-30T14:00:00Z' }],
      },
      body: 'Existing post',
    },
  })
  const sent: { conversationId: string; message: string }[] = []
  const conversationRunner = {
    send: async (props: { conversationId: string; message: string }) => {
      sent.push(props)
      return undefined as never
    },
  }
  const now = new Date('2026-12-30T12:00:00Z')
  assert.equal((await runDailyContent({ root, conversationRunner, now })).started, 2)
  assert.equal(sent.length, 2)
  assert.ok(sent[0]!.message.includes('2026-12-30T18:00:00.000Z'))
  assert.ok(sent[1]!.message.includes('2026-12-30T22:00:00.000Z'))
  assert.notEqual(sent[0]!.conversationId, sent[1]!.conversationId)
  assert.equal((await runDailyContent({ root, conversationRunner, now })).started, 0)
  assert.equal(
    (await readDailyContentState({ root })).state.runs[0]!.conversationIds.length,
    2,
  )
})

test('an evening run drafts the next day and counts posts already planned that day', async (t) => {
  const { execFileSync } = await import('node:child_process')
  const { runDailyContent } =
    await import('../src/modules/content/server/dailyContentRuns/dailyContentRuns')
  const { resolveActivityProject } =
    await import('../src/core/activity/projectActivity/projectActivity')
  const { mutateContent } =
    await import('../src/modules/content/core/content/contentIndex/contentIndex')
  const root = await mkdtemp(join(tmpdir(), 'daily-evening-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  await writeFile(
    join(root, 'content-scheduling.json'),
    JSON.stringify({
      ...settings,
      postingTimes: ['09:00', '13:00', '18:00'],
      generationTime: '21:00',
    }),
  )
  const { project } = await resolveActivityProject({ root })
  await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: {
        title: 'Planned for tomorrow morning',
        type: 'social',
        schedule: [{ destination: 'bluesky', scheduledAt: '2026-12-31T15:30:00Z' }],
      },
      body: 'Existing post',
    },
  })
  const sent: { conversationId: string; message: string }[] = []
  const conversationRunner = {
    send: async (props: { conversationId: string; message: string }) => {
      sent.push(props)
      return undefined as never
    },
  }
  const now = new Date('2026-12-31T02:05:00Z')
  assert.equal((await runDailyContent({ root, conversationRunner, now })).started, 2)
  assert.ok(sent[0]!.message.includes('2026-12-31T14:00:00.000Z'))
  assert.ok(sent[1]!.message.includes('2026-12-31T18:00:00.000Z'))
  assert.equal((await readDailyContentState({ root })).state.runs[0]!.day, '2026-12-30')
})

test('a generation startup failure is visible and is not retried on the next tick', async (t) => {
  const { execFileSync } = await import('node:child_process')
  const { runDailyContent } =
    await import('../src/modules/content/server/dailyContentRuns/dailyContentRuns')
  const root = await mkdtemp(join(tmpdir(), 'daily-failed-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  await writeFile(join(root, 'content-scheduling.json'), JSON.stringify(settings))
  let calls = 0
  const conversationRunner = {
    send: async () => {
      calls += 1
      throw new Error('Provider unavailable')
    },
  }
  const now = new Date('2026-12-30T12:00:00Z')
  await assert.rejects(
    runDailyContent({ root, conversationRunner, now }),
    /Provider unavailable/,
  )
  const run = (await readDailyContentState({ root })).state.runs[0]!
  assert.equal(run.status, 'failed')
  assert.equal(run.error, 'Provider unavailable')
  assert.equal((await runDailyContent({ root, conversationRunner, now })).started, 0)
  assert.equal(calls, 1)
})

test('daily scheduler isolates invalid projects and dispatches with the host credential', async (t) => {
  const { dailyContentSource } =
    await import('../desktop/scheduler/dailyContentSource/dailyContentSource')
  const root = await mkdtemp(join(tmpdir(), 'daily-source-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const good = join(root, 'good'),
    bad = join(root, 'bad')
  await mkdir(good)
  await mkdir(bad)
  await writeFile(join(good, 'content-scheduling.json'), JSON.stringify(settings))
  await writeFile(join(bad, 'content-scheduling.json'), 'invalid')
  const errors: unknown[] = []
  const source = dailyContentSource({
    projects: () => [
      { path: good, available: true },
      { path: bad, available: true },
    ],
    globalRoot: () => root,
    reportError: (error) => errors.push(error),
  })
  const peek = await source.peek({ now: new Date('2026-12-30T12:00:00Z') })
  assert.deepEqual(peek.due, [good])
  assert.equal(errors.length, 1)
  let called = false
  await source.fire({
    directory: good,
    server: { url: 'http://localhost:1234', hostToken: 'test-only-token' },
    reportError: () => {},
    fetch: (async (url, init) => {
      assert.equal(
        String(url),
        'http://localhost:1234/api/content/generation/scheduled-runs',
      )
      assert.equal(
        new Headers(init?.headers).get('x-agent-center-host'),
        'test-only-token',
      )
      called = true
      return Response.json({ started: 0 })
    }) as typeof fetch,
  })
  assert.equal(called, true)
})
