import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { RecipesPanel } from '../../src/modules/recipes/ui'
import type { RecipeDetail, RecipeSummary } from '../../src/schemas/recipe.schema'

const habitText =
  'When a request leaves a real choice, show two or three options and wait for the choice.'

const summaries: RecipeSummary[] = [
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
    description: 'Every Friday afternoon, a look at the whole project.',
    when: 'Fridays at 16:00',
    color: '#3f7f74',
    source: 'built-in',
    state: 'add',
    kind: 'scheduled',
    runsIn30Days: 0,
    neededYouIn30Days: 0,
  },
]

const standupDetail: RecipeDetail = {
  ...summaries[0]!,
  about: 'Standups are easier to write from evidence than from memory.',
  adds: [
    { label: 'Schedule', text: 'Weekdays at 9:00' },
    { label: 'Safe', text: 'Read-only; it drafts and never posts anything' },
  ],
  examples: [
    {
      title: 'Standup for Tuesday',
      body: '**Yesterday**\n- Finished the CSV export.',
      card: 'Standup ready',
      options: ['Copy it', 'Make it shorter'],
    },
    { title: 'Standup for Monday', body: 'Mostly investigation.', options: [] },
  ],
  workFolder: '/project/.agent-center/recipe-work/daily-standup',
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
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const path = String(input)
    if (path === '/api/recipes') return Response.json({ recipes: summaries, errors: [] })
    if (path === '/api/recipes/daily-standup')
      return Response.json({ recipe: standupDetail })
    if (init?.method === 'POST') return Response.json({ on: true })
    return Response.json({})
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch }
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('the grid shows each recipe with its switch, run line, or Add', async () => {
  const { fetch } = stubApi()
  const screen = await render(withCache(<RecipesPanel />))
  await expect.element(screen.getByRole('heading', { name: 'Recipes' })).toBeVisible()
  await expect
    .element(screen.getByText('12 runs in 30 days · 2 needed you'))
    .toBeVisible()
  await expect.element(screen.getByText('Weekly step back')).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Add' })).toBeVisible()

  // Switching a habit on sends the wording the card was given.
  await screen.getByRole('switch', { name: 'Show a few options on' }).click()
  await vi.waitFor(() =>
    expect(
      fetch.mock.calls.some(([path]) => path === '/api/recipes/show-a-few-options/on'),
    ).toBe(true),
  )
  const call = fetch.mock.calls.find(
    ([path]) => path === '/api/recipes/show-a-few-options/on',
  )
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({
    on: true,
    name: 'Show a few options',
    habit: habitText,
  })
})

test('a recipe page shows what it sets up, its examples, schedules and runs', async () => {
  stubApi()
  const screen = await render(withCache(<RecipesPanel />))
  await screen.getByRole('button', { name: 'Open Daily standup' }).click()
  await expect.element(screen.getByText('What it sets up')).toBeVisible()
  await expect.element(screen.getByText('Standup ready')).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Run now' })).toBeVisible()
  await expect.element(screen.getByText('Daily standup · Wed 10 Mar')).toBeVisible()
  await expect.element(screen.getByText('Needs you')).toBeVisible()
  await expect.element(screen.getByText('Failed: Provider offline')).toBeVisible()
  await expect.element(screen.getByText('Failed', { exact: true })).toBeVisible()
  await screen.getByRole('tab', { name: 'Example 2' }).click()
  await expect.element(screen.getByText('Mostly investigation.')).toBeVisible()

  // Remove asks for confirmation before deleting.
  await screen.getByRole('button', { name: 'Remove' }).click()
  await expect
    .element(screen.getByRole('heading', { name: 'Remove Daily standup?' }))
    .toBeVisible()
})

test('toggling a changed habit from the card opens the recipe page instead of enabling it unseen', async () => {
  const changedSummaries: RecipeSummary[] = summaries.map((item) =>
    item.id === 'show-a-few-options' ? { ...item, habitChanged: true } : item,
  )
  const habitDetail: RecipeDetail = {
    ...changedSummaries[1]!,
    adds: [],
    examples: [],
    schedules: [],
    runs: [],
  }
  const fetch = vi.fn(async (input: string) => {
    const path = String(input)
    if (path === '/api/recipes')
      return Response.json({ recipes: changedSummaries, errors: [] })
    if (path === '/api/recipes/show-a-few-options')
      return Response.json({ recipe: habitDetail })
    return Response.json({})
  })
  vi.stubGlobal('fetch', fetch)
  const screen = await render(withCache(<RecipesPanel />))
  await screen.getByRole('switch', { name: 'Show a few options on' }).click()
  await expect
    .element(screen.getByText('What every agent is told while it is on'))
    .toBeVisible()
  expect(
    fetch.mock.calls.some(([path]) => path === '/api/recipes/show-a-few-options/on'),
  ).toBe(false)
})
