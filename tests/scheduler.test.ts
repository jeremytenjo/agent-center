import assert from 'node:assert/strict'
import test from 'node:test'

import {
  projectForCheckout,
  publishingSource,
} from '../desktop/scheduler/publishingSource/publishingSource'
import {
  createScheduler,
  schedulerEnabled,
  type ScheduleSource,
} from '../desktop/scheduler/scheduler'
import { isPhoneApiRequestAllowed } from '../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'

const fakeFetch = (calls: { url: string; token: string | null }[]) =>
  (async (url: string, init: RequestInit) => {
    calls.push({ url, token: new Headers(init.headers).get('x-agent-center-host') })
    return new Response('{"processed":1}', { status: 200 })
  }) as typeof fetch

test('schedulerEnabled is on in Agent Center, off in Preview, and honours every flag', () => {
  assert.equal(schedulerEnabled({ build: 'everyday', env: {} }).enabled, true)
  assert.equal(schedulerEnabled({ build: 'dev', env: {} }).enabled, false)
  for (const flag of [
    'AGENT_CENTER_SCHEDULER',
    'AGENT_CENTER_JOB_SCHEDULER',
    'AGENT_CENTER_RECIPE_SCHEDULER',
  ]) {
    assert.equal(schedulerEnabled({ build: 'dev', env: { [flag]: '1' } }).enabled, true)
    assert.equal(
      schedulerEnabled({ build: 'everyday', env: { [flag]: '0' } }).enabled,
      false,
    )
  }
})

test('projectForCheckout prefers the project at the repository root, then one inside it', () => {
  const projects = [
    { path: '/repo/site', available: true },
    { path: '/repo', available: true },
    { path: '/other', available: true },
    { path: '/gone', available: false },
  ]
  assert.deepEqual(projectForCheckout({ checkout: '/repo', projects }), {
    directory: '/repo',
  })
  assert.deepEqual(
    projectForCheckout({ checkout: '/repo', projects: projects.slice(0, 1) }),
    { directory: '/repo/site' },
  )
  assert.deepEqual(projectForCheckout({ checkout: '/gone', projects }), {})
  assert.deepEqual(projectForCheckout({ checkout: '/repository', projects }), {})
})

test('the scheduler sends due posts through each project server and reports the next one', async () => {
  const calls: { url: string; token: string | null }[] = []
  let sent = false
  const scheduler = createScheduler({
    sources: [
      publishingSource({
        projects: () => [
          { path: '/a', available: true },
          { path: '/b', available: true },
        ],
        peek: () => ({
          checkouts: [
            { checkout: '/a', due: !sent },
            { checkout: '/b', due: false, nextAt: '2027-01-02T10:00:00.000Z' },
            { checkout: '/unregistered', due: true },
          ],
        }),
      }),
    ],
    serverFor: async (directory) => {
      sent = true
      return { url: `http://server${directory}`, hostToken: 'secret' }
    },
    fetch: fakeFetch(calls),
    reportError: (error) => assert.fail(String(error)),
  })
  await scheduler.tick()
  assert.deepEqual(calls, [
    { url: 'http://server/a/api/content/publishing/scheduled-runs', token: 'secret' },
  ])
  assert.deepEqual(scheduler.status(), {
    active: true,
    next: { at: '2027-01-02T10:00:00.000Z', label: 'Scheduled post' },
  })
})

test('one failing source never stops the others, and the earliest next run wins', async () => {
  const errors: string[] = []
  const fired: string[] = []
  const source = (props: {
    id: string
    due: string[]
    next?: string
    fail?: boolean
  }): ScheduleSource => ({
    id: props.id,
    peek: async () => {
      if (props.fail) throw new Error(`${props.id} peek failed`)
      return {
        due: fired.includes(props.id) ? [] : props.due,
        active: true,
        ...(props.next ? { next: { at: props.next, label: props.id } } : {}),
      }
    },
    fire: async ({ directory }) => {
      fired.push(props.id)
      if (directory === '/broken') throw new Error('fire failed')
    },
  })
  const scheduler = createScheduler({
    sources: [
      source({ id: 'late', due: ['/broken'], next: '2027-01-03T00:00:00.000Z' }),
      source({ id: 'early', due: [], next: '2027-01-01T00:00:00.000Z' }),
      source({ id: 'bad', due: [], fail: true }),
    ],
    serverFor: async () => ({ url: 'http://server', hostToken: 'secret' }),
    reportError: (error) => errors.push(error instanceof Error ? error.message : ''),
  })
  await scheduler.tick()
  assert.deepEqual(fired, ['late'])
  assert.deepEqual(errors.sort(), ['bad peek failed', 'fire failed'])
  assert.equal(scheduler.status().next?.label, 'early')
})

test('a server without a host token is reported instead of fired', async () => {
  const errors: string[] = []
  const scheduler = createScheduler({
    sources: [
      {
        id: 'posts',
        peek: async () => ({ due: ['/a'], active: true }),
        fire: async () => assert.fail('must not fire'),
      },
    ],
    serverFor: async () => ({ url: 'http://server' }),
    reportError: (error) => errors.push(error instanceof Error ? error.message : ''),
  })
  await scheduler.tick()
  assert.match(errors[0]!, /no host token/)
})

test('phones cannot trigger scheduled posts', () => {
  assert.equal(
    isPhoneApiRequestAllowed({
      method: 'POST',
      pathname: '/api/content/publishing/scheduled-runs',
    }).allowed,
    false,
  )
  assert.equal(
    isPhoneApiRequestAllowed({ method: 'POST', pathname: '/api/content/publishing' })
      .allowed,
    true,
  )
})

test('a due portfolio publish fires its project like a queued post', async () => {
  const source = publishingSource({
    projects: () => [
      { path: '/a', available: true },
      { path: '/b', available: true },
    ],
    peek: () => ({ checkouts: [{ checkout: '/a', due: true }] }),
    peekPortfolio: async () => ({
      projects: [
        { directory: '/a', due: true },
        { directory: '/b', due: false, nextAt: '2027-01-04T09:00:00.000Z' },
      ],
    }),
  })
  const peeked = await source.peek({ now: new Date('2027-01-01T00:00:00.000Z') })
  assert.deepEqual(peeked.due, ['/a'])
  assert.equal(peeked.active, true)
  assert.equal(peeked.next?.at, '2027-01-04T09:00:00.000Z')
})

test('a changed publishing plan fires its project once while automatic scheduling is on', async () => {
  let modifiedAt = 1
  let auto = true
  const posted: string[] = []
  const source = publishingSource({
    projects: () => [{ path: '/a', available: true }],
    peek: () => ({ checkouts: [] }),
    peekPortfolio: async () => ({ projects: [] }),
    peekPlans: () => ({ plans: [{ directory: '/a', modifiedAt }] }),
    autoSchedule: () => auto,
  })
  const now = new Date('2027-01-01T00:00:00.000Z')
  const fetch = (async (url: string) => {
    posted.push(new URL(url).pathname)
    return new Response('{}', { status: 200 })
  }) as unknown as typeof globalThis.fetch
  const server = { url: 'http://server', hostToken: 'secret' }

  assert.deepEqual((await source.peek({ now })).due, ['/a'])
  await source.fire({ directory: '/a', server, fetch, reportError: () => {} })
  assert.deepEqual(posted, [
    '/api/content/publishing/scheduled-plan',
    '/api/content/publishing/scheduled-runs',
  ])
  // The same plan is not handed over again; a changed one is.
  assert.deepEqual((await source.peek({ now })).due, [])
  modifiedAt = 2
  assert.deepEqual((await source.peek({ now })).due, ['/a'])
  auto = false
  const off = await source.peek({ now })
  assert.deepEqual(off.due, [])
  assert.equal(off.active, false)
})

test('the phone cannot trigger automatic plan scheduling', () => {
  assert.equal(
    isPhoneApiRequestAllowed({
      method: 'POST',
      pathname: '/api/content/publishing/scheduled-plan',
    }).allowed,
    false,
  )
})
