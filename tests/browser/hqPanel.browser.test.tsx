import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { HqPanel } from '../../src/modules/hq/ui'
import type { HqChartSpec, HqPage } from '../../src/schemas/hq.schema'

const notes: HqPage = {
  id: 'notes',
  file: 'hq/notes.md',
  title: 'Notes',
  body: '# Launch\n\nSee [Roadmap](./roadmap.md).\n\n```hq-chart\nerrors-by-day\n```\n',
  revision: 'r1',
}
const roadmap: HqPage = {
  id: 'roadmap',
  file: 'hq/roadmap.md',
  title: 'Roadmap',
  body: 'Q1 plans',
  revision: 'r2',
}
const chart: HqChartSpec = {
  id: 'errors-by-day',
  title: 'Errors by day',
  query: 'SELECT 1',
  chart: { type: 'number', y: ['errors'] },
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubApi() {
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    if (path === '/api/hq/pages')
      return Response.json({
        directory: 'hq',
        pages: [
          { id: 'notes', title: 'Notes', children: [] },
          { id: 'roadmap', title: 'Roadmap', children: [] },
        ],
      })
    if (path === '/api/hq/page' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { title: string; body: string }
      return Response.json({ page: { ...notes, ...body, revision: 'r3' } })
    }
    if (path === '/api/hq/page')
      return Response.json({
        page: url.searchParams.get('id') === 'roadmap' ? roadmap : notes,
      })
    if (path === '/api/hq/entries')
      return Response.json({
        entries: [
          {
            id: 'journal/2026/12/2026-12-18-standup',
            title: 'Standup',
            kind: 'standup',
            date: '2026-12-18',
          },
        ],
      })
    if (path === '/api/hq/analytics')
      return Response.json({
        analytics: {
          settings: { host: 'https://us.posthog.com', projectId: '42' },
          hasKey: true,
          dashboard: { widgets: [{ chartId: 'errors-by-day', size: 'md' }] },
          charts: [chart],
        },
      })
    if (path === '/api/hq/charts/errors-by-day') return Response.json({ chart })
    if (path === '/api/hq/charts/errors-by-day/data')
      return Response.json({
        result: { columns: ['errors'], rows: [[1234]], truncated: false },
      })
    return Response.json({})
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch }
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('HQ opens the first page with its chart block and follows page links', async () => {
  stubApi()
  const screen = await render(withCache(<HqPanel />))
  await expect
    .element(screen.getByRole('textbox', { name: 'Page title' }))
    .toHaveValue('Notes')
  await expect.element(screen.getByRole('heading', { name: 'Launch' })).toBeVisible()
  // The fenced hq-chart block draws the live chart.
  await expect.element(screen.getByText('1,234')).toBeVisible()
  await screen.getByRole('link', { name: 'Roadmap' }).click()
  await expect
    .element(screen.getByRole('textbox', { name: 'Page title' }))
    .toHaveValue('Roadmap')
})

test('viewing pages never saves them', async () => {
  const { fetch } = stubApi()
  const screen = await render(withCache(<HqPanel />))
  await expect.element(screen.getByRole('heading', { name: 'Launch' })).toBeVisible()
  await screen.getByRole('button', { name: 'Roadmap' }).click()
  await expect
    .element(screen.getByRole('textbox', { name: 'Page title' }))
    .toHaveValue('Roadmap')
  await new Promise((resolve) => setTimeout(resolve, 1200))
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([])
})

test('editing the title saves the page with its revision', async () => {
  const { fetch } = stubApi()
  const screen = await render(withCache(<HqPanel />))
  const title = screen.getByRole('textbox', { name: 'Page title' })
  await expect.element(title).toHaveValue('Notes')
  await title.fill('Launch notes')
  await vi.waitFor(
    () => {
      const save = fetch.mock.calls.find(
        ([input, init]) =>
          String(input).startsWith('/api/hq/page?') && init?.method === 'POST',
      )
      expect(save).toBeTruthy()
      const body = JSON.parse(String(save![1]!.body)) as {
        title: string
        revision: string
      }
      expect(body.title).toBe('Launch notes')
      expect(body.revision).toBe('r1')
    },
    { timeout: 3000 },
  )
  await expect.element(screen.getByText('Saved')).toBeVisible()
})

test('the journal lists entries and analytics shows the dashboard', async () => {
  stubApi()
  const screen = await render(withCache(<HqPanel />))
  await screen.getByRole('button', { name: 'Journal' }).click()
  await expect.element(screen.getByRole('heading', { name: 'Journal' })).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'standup Standup' }))
    .toBeVisible()
  await screen.getByRole('button', { name: 'Analytics' }).click()
  await expect
    .element(screen.getByText('PostHog project 42 at us.posthog.com.'))
    .toBeVisible()
  await expect.element(screen.getByText('Errors by day')).toBeVisible()
  await expect.element(screen.getByText('1,234')).toBeVisible()
})
