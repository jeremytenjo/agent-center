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
  openPostingSlots,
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
import { publishingRequest } from '../src/modules/content/core/publishing/publishingRequest/publishingRequest'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { execFileSync } from 'node:child_process'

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

test('a paired phone saves the daily routine without the desktop confirmation', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'daily-phone-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  assert.equal(
    isPhoneApiRequestAllowed({ method: 'POST', pathname: '/api/content/publishing' })
      .allowed,
    true,
  )
  await publishingRequest({
    root,
    request: {
      operation: 'set-scheduling-settings',
      projectId: project.projectId,
      settings: { enabled: true },
    },
  })
  assert.deepEqual((await readContentScheduling({ root })).overrides, { enabled: true })
  // Publishing itself still needs the desktop window.
  await assert.rejects(
    publishingRequest({
      root,
      request: { operation: 'set-auto-schedule', enabled: true },
    }),
    /desktop/,
  )
})

test('daily timing is due once a day after the generation time', () => {
  const timing = dailyContentTiming({ settings, now: new Date('2026-12-30T19:00:00Z') })
  assert.equal(timing.day, '2026-12-30')
  assert.equal(timing.due, true)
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

test('open slots start after now, skip planned posts and fill each day in order', () => {
  const evening = {
    ...settings,
    postingTimes: ['18:00', '09:00', '13:00'],
    generationTime: '21:00',
  }
  const { slots } = openPostingSlots({
    settings: evening,
    now: new Date('2026-12-31T02:05:00Z'),
    days: 3,
    plannedOn: (day) => (day === '2026-12-31' ? 1 : 0),
    taken: (at) => at === '2026-12-31T14:00:00.000Z',
  })
  assert.deepEqual(slots, [
    '2026-12-31T18:00:00.000Z',
    '2026-12-31T23:00:00.000Z',
    '2027-01-01T14:00:00.000Z',
    '2027-01-01T18:00:00.000Z',
    '2027-01-01T23:00:00.000Z',
  ])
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

test('a daily run starts one Content Agent conversation with the open slots, once', async (t) => {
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
        schedule: [{ destination: 'bluesky', scheduledAt: '2026-12-31T14:00:00Z' }],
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
  assert.equal((await runDailyContent({ root, conversationRunner, now })).started, 1)
  assert.equal(sent.length, 1)
  const { message } = sent[0]!
  assert.ok(message.includes('daily content run for 2026-12-30'))
  assert.ok(!message.includes('2026-12-31T14:00:00.000Z'))
  // The first run reviews the day before it; later runs start where the last one did.
  assert.ok(message.includes('from 2026-12-30T02:05:00.000Z to 2026-12-31T02:05:00.000Z'))
  assert.ok(
    message.indexOf('2026-12-31T18:00:00.000Z') <
      message.indexOf('2027-01-01T14:00:00.000Z'),
  )
  assert.equal((await runDailyContent({ root, conversationRunner, now })).started, 0)
  const run = (await readDailyContentState({ root })).state.runs[0]!
  assert.equal(run.day, '2026-12-30')
  assert.deepEqual(run.conversationIds, [sent[0]!.conversationId])
  const { getAgentConversation } =
    await import('../src/core/agents/agentConversations/agentConversations')
  const created = await getAgentConversation({ root, id: sent[0]!.conversationId })
  assert.deepEqual(created.subject, { kind: 'daily-content', day: '2026-12-30' })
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
