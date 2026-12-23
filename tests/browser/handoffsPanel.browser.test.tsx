import { conversationBackground } from './utils/conversationBackground'
import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { AgentConversationPane } from '../../src/modules/conversations/ui/AgentConversationPane/AgentConversationPane'
import { HandoffsPanel } from '../../src/modules/handoffs/ui/HandoffsPanel/HandoffsPanel'
import { HandoffsTabTitle } from '../../src/modules/handoffs/ui/HandoffsPanel/HandoffsTabTitle/HandoffsTabTitle'
import {
  HANDOFFS_PANEL_REQUEST_EVENT,
  openHandoffsPanel,
  registerHandoffsPanelHost,
} from '../../src/modules/handoffs/lib/handoffsPanel/handoffsPanel'
import fixtures from './fixtures/handoffs.json'

/**
 * The responses come from the real API (see `fixtures/generateHandoffFixtures.ts`):
 * one Manager with an accepted, a failed and a flagged handoff, and a second
 * initiative awaiting authorization.
 */
const { ids } = fixtures
const responses = fixtures.responses as Record<string, unknown>

let unregister: (() => void) | null = null

beforeEach(() => {
  localStorage.clear()
  window.location.hash = ''
})

afterEach(() => {
  unregister?.()
  unregister = null
  vi.unstubAllGlobals()
})

function stubApi() {
  const fetch = mockApi(async ({ url: input }) => {
    const background = conversationBackground(input)
    if (background) return background
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = String(input)
    if (path === `/api/agent-conversations/${ids.manager}/inbox`)
      return Response.json({ ok: true })
    if (path in responses) return Response.json(responses[path])
    if (path === '/api/agent-models') return Response.json({ models: [] })
  })

  return { fetch }
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('the panel groups handoffs under their Manager and initiative, with server counts', async () => {
  const { fetch } = stubApi()
  const screen = await render(withCache(<HandoffsPanel />))
  const panel = screen.getByTestId('handoffs-panel')
  await expect.element(panel.getByRole('tab', { name: 'Current Project' })).toBeVisible()
  // No conversation is open, so the agent scope is not available.
  await expect.element(panel.getByRole('tab', { name: 'Current Agent' })).toBeDisabled()
  await expect.element(panel.getByText('Needs attention: 3')).toBeVisible()
  await expect.element(panel.getByTestId('handoff-manager-group')).toBeVisible()
  await expect.element(panel.getByText('Speed up queries')).toBeVisible()
  await expect.element(panel.getByText('Clean up logs')).toBeVisible()
  await expect.element(panel.getByText('Index events')).toBeVisible()
  await expect.element(panel.getByText('Tune the cache')).toBeVisible()
  await expect.element(panel.getByText('Migrate the schema')).toBeVisible()
  await expect.element(panel.getByText('1 of 3 handoffs accepted')).toBeVisible()
  await expect
    .element(panel.getByText('Choose which conversation continues this work.'))
    .toBeVisible()

  // The attention count filters on the server.
  await panel.getByRole('button', { name: 'Needs attention: 3' }).click()
  await expect.element(panel.getByText('Index events')).not.toBeInTheDocument()
  await expect.element(panel.getByText('Tune the cache')).toBeVisible()
  expect(
    fetch.mock.calls.some(
      ([path]) => String(path) === '/api/handoffs/overview?filter=attention',
    ),
  ).toBe(true)
  // The choice is kept for the next visit.
  const stored = Object.keys(localStorage).find((key) => key.includes('handoffs-panel'))
  expect(localStorage.getItem(stored ?? '')).toContain('"filter":"attention"')
})

test('a handoff opens its detail with Exchange, Live Output and Artifacts, and back returns to the list', async () => {
  stubApi()
  const screen = await render(withCache(<HandoffsPanel />))
  const panel = screen.getByTestId('handoffs-panel')
  await panel.getByText('Index events').click()
  const detail = screen.getByTestId('handoff-detail')
  await expect.element(detail).toBeVisible()
  await expect
    .element(detail.getByRole('heading', { name: 'Index events' }))
    .toBeVisible()
  await expect
    .element(detail.getByRole('tab', { name: 'Exchange' }))
    .toHaveAttribute('data-state', 'active')
  await expect
    .element(detail.getByText('Added the index and measured the dashboard.').first())
    .toBeVisible()
  await expect
    .element(detail.getByText(/not verified by Agent Center/).first())
    .toBeVisible()

  await detail.getByRole('tab', { name: 'Live Output' }).click()
  await expect
    .element(detail.getByRole('button', { name: 'Open implementation conversation' }))
    .toBeVisible()

  await detail.getByRole('tab', { name: 'Artifacts' }).click()
  await expect.element(detail.getByText('Recorded by Agent Center').first()).toBeVisible()
  await expect.element(detail.getByText('src/db/indexes.sql').first()).toBeVisible()

  await detail.getByRole('button', { name: 'All handoffs' }).click()
  await expect.element(screen.getByTestId('handoff-detail')).not.toBeInTheDocument()
  await expect.element(panel.getByText('Tune the cache')).toBeVisible()
})

test('a failed handoff shows why, kept apart from what the agent reported', async () => {
  stubApi()
  const screen = await render(withCache(<HandoffsPanel />))
  await screen.getByTestId('handoffs-panel').getByText('Tune the cache').click()
  const detail = screen.getByTestId('handoff-detail')
  await expect
    .element(
      detail.getByText(
        'The latest attempt failed: The implementation turn ended without a report.',
      ),
    )
    .toBeVisible()
  // What Agent Center recorded is separate from any report the agent submitted.
  await expect
    .element(detail.getByText('No implementation report was submitted for this attempt.'))
    .toBeVisible()
})

test('a panel request opens a handoff directly', async () => {
  stubApi()
  const screen = await render(withCache(<HandoffsPanel />))
  await expect.element(screen.getByText('Index events').first()).toBeVisible()
  openHandoffsPanel({ handoffId: ids.flagged, tab: 'exchange' })
  const detail = screen.getByTestId('handoff-detail')
  await expect
    .element(detail.getByRole('heading', { name: 'Migrate the schema' }))
    .toBeVisible()
  await expect
    .element(detail.getByText('Choose which conversation continues this work.'))
    .toBeVisible()
})

test('the tab title counts what needs attention and opens the filtered panel', async () => {
  stubApi()
  const requests: unknown[] = []
  const shown: unknown[] = []
  const onRequest = (event: Event) => requests.push((event as CustomEvent).detail)
  const onShow = (event: Event) => shown.push((event as CustomEvent).detail)
  window.addEventListener(HANDOFFS_PANEL_REQUEST_EVENT, onRequest)
  window.addEventListener('workspace-show-panel', onShow)
  try {
    const screen = await render(withCache(<HandoffsTabTitle />))
    const badge = screen.getByTestId('handoffs-attention-count')
    await expect.element(badge).toHaveTextContent('3')
    await expect.element(badge).toHaveAttribute('title', '3 need your attention')
    // Not a control inside the tab (nested interaction); the tab's name has the count.
    await expect.element(badge).toHaveAttribute('aria-hidden', 'true')
    await badge.click()
    expect(requests).toEqual([{ filter: 'attention' }])
    expect(shown).toEqual(['handoffs'])
  } finally {
    window.removeEventListener(HANDOFFS_PANEL_REQUEST_EVENT, onRequest)
    window.removeEventListener('workspace-show-panel', onShow)
  }
})

test('a delivered report shows a compact card with the current state and the full message collapsed', async () => {
  stubApi()
  unregister = registerHandoffsPanelHost().unregister
  const shown: unknown[] = []
  const onShow = (event: Event) => shown.push((event as CustomEvent).detail)
  window.addEventListener('workspace-show-panel', onShow)
  try {
    const screen = await render(
      withCache(<AgentConversationPane conversationId={ids.manager} />),
    )
    const card = screen.getByTestId('handoff-report-card').first()
    await expect.element(card).toBeVisible()
    await expect.element(card.getByText('Index events')).toBeVisible()
    await expect.element(card.getByText('Accepted')).toBeVisible()
    await expect
      .element(card.getByText('Added the index and measured the dashboard.'))
      .toBeVisible()
    // The provenance line still marks the message and links to the implementation.
    await expect
      .element(screen.getByText('Implementation report · Index events (completed)'))
      .toBeVisible()
    await expect
      .element(
        screen
          .getByRole('button', { name: 'Full message delivered to the Manager' })
          .first(),
      )
      .toHaveAttribute('aria-expanded', 'false')
    await card.getByRole('button', { name: 'View exchange' }).click()
    expect(shown).toEqual(['handoffs'])
  } finally {
    window.removeEventListener('workspace-show-panel', onShow)
  }
})

test('the exchange shows a question answered by the Manager and its structured review; live output marks the answer turn', async () => {
  stubApi()
  const screen = await render(withCache(<HandoffsPanel />))
  await screen.getByTestId('handoffs-panel').getByText('Index events').first().click()
  const detail = screen.getByTestId('handoff-detail')
  const clarification = detail.getByTestId('handoff-clarification')
  await expect.element(clarification).toBeVisible()
  await expect.element(clarification.getByText('Question to the Manager')).toBeVisible()
  await expect
    .element(
      clarification.getByText('Which index name should I use for the events table?'),
    )
    .toBeVisible()
  await expect.element(clarification.getByText('Manager answered')).toBeVisible()
  await expect
    .element(clarification.getByText(/Use events_project_time; it matches/))
    .toBeVisible()
  await expect
    .element(clarification.getByText(/asked through its handoff tool/))
    .toBeVisible()

  const review = detail.getByTestId('handoff-review-details')
  await expect.element(review.getByText('Dashboard loads under one second')).toBeVisible()
  await expect
    .element(review.getByText('No runtime-recorded timing for the dashboard.'))
    .toBeVisible()

  await detail.getByRole('tab', { name: 'Live Output' }).click()
  await expect
    .element(detail.getByTestId('handoff-execution-clarification-answer'))
    .toBeVisible()
})

afterEach(expectEveryRequestMocked)
