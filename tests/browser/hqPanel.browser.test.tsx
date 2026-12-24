import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { HqAnalytics } from '../../src/modules/hq/ui/HqAnalytics/HqAnalytics'
import { HqPanel } from '../../src/modules/hq/ui/HqPanel/HqPanel'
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
  const pageList: {
    id: string
    title: string
    isFolder?: boolean
    children: unknown[]
  }[] = [
    { id: 'notes', title: 'Notes', children: [] },
    { id: 'roadmap', title: 'Roadmap', children: [] },
  ]
  const fetch = mockApi(async ({ url: input, init }) => {
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    if (path === '/api/hq/pages')
      return Response.json({
        directory: 'hq',
        pages: pageList,
      })
    if (path === '/api/hq/folders' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { title: string }
      const folder = {
        id: body.title.toLowerCase().replace(/\s+/g, '-'),
        title: body.title,
        isFolder: true,
        children: [],
      }
      pageList.push(folder)
      return Response.json({ folder })
    }
    if (path === '/api/hq/page/rename' && init?.method === 'POST') {
      const id = url.searchParams.get('id') ?? ''
      const body = JSON.parse(String(init.body)) as { title: string }
      const item = pageList.find((entry) => entry.id === id)
      if (item) item.title = body.title
      return Response.json({ id, title: body.title })
    }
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
  })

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

test('the journal lists entries and analytics renders as its own panel', async () => {
  stubApi()
  const screen = await render(withCache(<HqPanel />))
  await screen.getByRole('button', { name: 'Journal' }).click()
  await expect.element(screen.getByRole('heading', { name: 'Journal' })).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'standup Standup' }))
    .toBeVisible()
  expect(screen.getByRole('button', { name: 'Analytics' }).elements()).toHaveLength(0)

  const analyticsScreen = await render(withCache(<HqAnalytics />))
  await expect
    .element(analyticsScreen.getByText('PostHog project 42 at us.posthog.com.'))
    .toBeVisible()
  await expect.element(analyticsScreen.getByText('Errors by day')).toBeVisible()
  await expect.element(analyticsScreen.getByText('1,234')).toBeVisible()
})

test('creating a folder adds it to the sidebar and toggles open', async () => {
  const { fetch } = stubApi()
  const screen = await render(withCache(<HqPanel />))
  await screen.getByRole('button', { name: 'New folder' }).click()
  await screen.getByRole('textbox', { name: 'Folder name' }).fill('Product')
  await screen.getByRole('button', { name: 'Create folder' }).click()
  await vi.waitFor(() => {
    const call = fetch.mock.calls.find(
      ([input, init]) => String(input) === '/api/hq/folders' && init?.method === 'POST',
    )
    expect(call).toBeTruthy()
  })
  const folderButton = screen.getByRole('button', { name: 'Product' })
  await expect.element(folderButton).toBeVisible()
  await folderButton.click()
  await expect.element(screen.getByText('Empty')).toBeVisible()
})

test('page actions live in the sidebar right-click context menu', async () => {
  stubApi()
  const screen = await render(withCache(<HqPanel />))
  await expect.element(screen.getByRole('heading', { name: 'Launch' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Ask about this' }).elements()).toHaveLength(
    0,
  )
  expect(screen.getByRole('button', { name: 'Add sub-page' }).elements()).toHaveLength(0)
  expect(screen.getByRole('button', { name: 'Delete page' }).elements()).toHaveLength(0)

  await screen.getByRole('button', { name: 'Notes' }).click({ button: 'right' })
  await expect
    .element(screen.getByRole('menuitem', { name: 'Ask about this' }))
    .toBeVisible()
  await expect
    .element(screen.getByRole('menuitem', { name: 'Add sub-page' }))
    .toBeVisible()
  await expect.element(screen.getByRole('menuitem', { name: 'Rename' })).toBeVisible()
  await expect.element(screen.getByRole('menuitem', { name: 'Delete' })).toBeVisible()
})

test('renaming a page from the sidebar context menu updates its title', async () => {
  const { fetch } = stubApi()
  const screen = await render(withCache(<HqPanel />))
  await expect.element(screen.getByRole('button', { name: 'Notes' })).toBeVisible()

  await screen.getByRole('button', { name: 'Notes' }).click({ button: 'right' })
  await screen.getByRole('menuitem', { name: 'Rename' }).click()
  const input = screen.getByRole('textbox', { name: 'Page title' })
  await expect.element(input).toHaveValue('Notes')
  await input.fill('Project Notes')
  await screen.getByRole('button', { name: 'Rename' }).click()

  await vi.waitFor(() => {
    const call = fetch.mock.calls.find(
      ([inputUrl, init]) =>
        String(inputUrl) === '/api/hq/page/rename?id=notes' && init?.method === 'POST',
    )
    expect(call).toBeTruthy()
  })
  await expect
    .element(screen.getByRole('button', { name: 'Project Notes' }))
    .toBeVisible()
})

afterEach(expectEveryRequestMocked)
