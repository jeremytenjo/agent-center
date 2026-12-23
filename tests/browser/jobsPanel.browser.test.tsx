import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { JobsPanel } from '../../src/modules/jobs/ui/JobsPanel/JobsPanel'
import type { JobDetail, JobSummary } from '../../src/schemas/job.schema'

const habitText =
  'When a request leaves a real choice, show two or three options and wait for the choice.'

const summaries: JobSummary[] = [
  {
    id: 'daily-standup',
    name: 'Daily standup',
    icon: '🗣️',
    description:
      'Each work morning, a draft of your standup from what happened yesterday.',
    when: 'Weekdays at 9:00',
    color: '#c9783f',
    source: 'built-in',
    state: 'on',
    kind: 'scheduled',
    setupConversationId: 'setup-1',
    runsIn30Days: 12,
    neededYouIn30Days: 2,
    nextRunAt: '2027-03-11T09:00:00.000Z',
  },
  {
    id: 'show-a-few-options',
    name: 'Show a few options',
    icon: '🔀',
    description: 'Agents show two or three options before building one.',
    color: '#5a6fd9',
    source: 'built-in',
    state: 'off',
    kind: 'habit',
    habit: habitText,
    runsIn30Days: 0,
    neededYouIn30Days: 0,
  },
  {
    id: 'weekly-step-back',
    name: 'Weekly step back',
    icon: '🔭',
    description: 'Every Friday afternoon, a look across your projects.',
    when: 'Fridays at 16:00',
    color: '#3f7f74',
    source: 'built-in',
    state: 'add',
    kind: 'scheduled',
    runsIn30Days: 0,
    neededYouIn30Days: 0,
  },
]

const standupDetail: JobDetail = {
  ...summaries[0]!,
  about: 'Standups are easier to write from evidence than from memory.',
  adds: [{ label: 'Schedule', text: 'Weekdays at 9:00' }],
  examples: [
    {
      title: 'Standup for Tuesday',
      body: '**Yesterday**\n- Finished the CSV export.',
      card: 'Standup ready',
      options: ['Copy it'],
    },
    { title: 'Standup for Monday', body: 'Mostly investigation.', options: [] },
  ],
  workFolder: '.agent-center/job-work/daily-standup',
  schedules: [
    {
      id: 'morning',
      title: 'Weekdays at 9:00',
      cron: '0 9 * * 1-5',
      paused: false,
      nextRunAt: '2027-03-11T09:00:00.000Z',
    },
  ],
  runs: [
    {
      conversationId: 'run-1',
      title: 'Daily standup · Wed 10 Mar',
      at: '2027-03-10T09:00:00.000Z',
      outcome: 'started',
      needsYou: true,
      working: false,
    },
    {
      title: 'Failed: Provider offline',
      at: '2027-03-09T09:00:00.000Z',
      outcome: 'failed',
      error: 'Provider offline',
      needsYou: false,
      working: false,
    },
  ],
}

beforeEach(() => {
  localStorage.clear()
  window.location.hash = ''
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubApi() {
  const fetch = mockApi(async ({ url: input, init }) => {
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = String(input)
    if (path === '/api/jobs') return Response.json({ jobs: summaries, errors: [] })
    if (path === '/api/jobs/daily-standup') return Response.json({ job: standupDetail })
    if (path === '/api/jobs/show-a-few-options/on' && init?.method === 'POST')
      return Response.json({ on: true })
  })

  return { fetch }
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('the grid shows each job with its switch, run line, or Add', async () => {
  const { fetch } = stubApi()
  const screen = await render(withCache(<JobsPanel />))
  await expect.element(screen.getByRole('heading', { name: 'Jobs' })).toBeVisible()
  await expect
    .element(screen.getByText('12 runs in 30 days · 2 needed you'))
    .toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Add' })).toBeVisible()

  await screen.getByRole('switch', { name: 'Show a few options on' }).click()
  await vi.waitFor(() =>
    expect(
      fetch.mock.calls.some(([path]) => path === '/api/jobs/show-a-few-options/on'),
    ).toBe(true),
  )
})

test('a job page shows details, failed runs, and remove confirmation', async () => {
  stubApi()
  const screen = await render(withCache(<JobsPanel />))
  await screen.getByRole('button', { name: 'Open Daily standup' }).click()
  await expect.element(screen.getByText('What it sets up')).toBeVisible()
  await expect.element(screen.getByText('Failed: Provider offline')).toBeVisible()
  await expect.element(screen.getByText('Failed', { exact: true })).toBeVisible()
  await screen.getByRole('button', { name: 'Remove' }).click()
  await expect
    .element(screen.getByRole('heading', { name: 'Remove Daily standup?' }))
    .toBeVisible()
})

test('toggling a changed habit from the card opens the job page instead of enabling unseen', async () => {
  const changed: JobSummary[] = summaries.map((item) =>
    item.id === 'show-a-few-options' ? { ...item, habitChanged: true } : item,
  )
  const habitDetail: JobDetail = {
    ...changed[1]!,
    adds: [],
    examples: [],
    schedules: [],
    runs: [],
  }
  const fetch = mockApi(async ({ url: input }) => {
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = String(input)
    if (path === '/api/jobs') return Response.json({ jobs: changed, errors: [] })
    if (path === '/api/jobs/show-a-few-options')
      return Response.json({ job: habitDetail })
  })

  const screen = await render(withCache(<JobsPanel />))
  await screen.getByRole('switch', { name: 'Show a few options on' }).click()
  await expect
    .element(screen.getByText('What every agent is told while it is on'))
    .toBeVisible()
  expect(
    fetch.mock.calls.some(([path]) => path === '/api/jobs/show-a-few-options/on'),
  ).toBe(false)
})

afterEach(expectEveryRequestMocked)
