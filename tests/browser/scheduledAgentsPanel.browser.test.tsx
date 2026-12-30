import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { expectEveryRequestMocked, stubApi } from './utils/stubApi'
import { ScheduledAgentsPanel } from '../../src/modules/scheduledAgents/ui/ScheduledAgentsPanel/ScheduledAgentsPanel'
import type { ScheduledAgentView } from '../../src/schemas/scheduledAgent.schema'

afterEach(() => {
  expectEveryRequestMocked()
  vi.unstubAllGlobals()
})

const depsCheck: ScheduledAgentView = {
  id: 'deps-check',
  folder: 'scheduled-agents/deps-check',
  state: 'on',
  schedule: { title: 'Weekdays at 9:00', cron: '0 9 * * 1-5' },
  nextAt: '2027-03-11T09:00:00.000Z',
  runs: [
    {
      agentId: 'deps-check',
      conversationId: 'run-1',
      at: '2027-03-10T09:00:00.000Z',
      outcome: 'started',
    },
  ],
}

const weekly: ScheduledAgentView = {
  id: 'weekly-cleanup',
  folder: 'scheduled-agents/weekly-cleanup',
  state: 'paused',
  schedule: { title: 'Mondays at 8:00', cron: '0 8 * * 1', paused: true },
  runs: [],
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('lists the scheduled agents and opens one to show its prompt and settings', async () => {
  stubApi(({ url, method }) => {
    if (method !== 'GET') return undefined
    if (url === '/api/scheduled-agents')
      return Response.json({ agents: [depsCheck, weekly] })
    if (url === '/api/scheduled-agents/deps-check') return Response.json(depsCheck)
    if (url === '/api/scheduled-agents/deps-check/task')
      return Response.json({
        task: '# Check dependencies\n\nOpen a PR for outdated ones.',
      })
  })
  const screen = await render(withCache(<ScheduledAgentsPanel />))
  const list = screen.getByRole('list', { name: 'Scheduled agents' })
  await expect.element(list.getByText('weekly-cleanup')).toBeVisible()
  await expect.element(list.getByText('Paused', { exact: true })).toBeVisible()
  await userEvent.click(list.getByText('deps-check'))

  await expect.element(screen.getByRole('heading', { name: 'deps-check' })).toBeVisible()
  await expect
    .element(screen.getByRole('heading', { name: 'Check dependencies' }))
    .toBeVisible()
  await expect.element(screen.getByText('Weekdays at 9:00')).toBeVisible()
  await expect.element(screen.getByText('0 9 * * 1-5')).toBeVisible()
  await expect
    .element(screen.getByText('Read TASK.md in this folder and do it.'))
    .toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Run now' })).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Open' })).toBeVisible()

  await userEvent.click(
    screen.getByRole('button', { name: 'Back to scheduled agents: deps-check' }),
  )
  await expect
    .element(screen.getByRole('list', { name: 'Scheduled agents' }))
    .toBeVisible()
})

test('shows an empty state without scheduled agents', async () => {
  stubApi(({ url }) => {
    if (url === '/api/scheduled-agents') return Response.json({ agents: [] })
  })
  const screen = await render(withCache(<ScheduledAgentsPanel />))
  await expect.element(screen.getByText('No scheduled agents yet')).toBeVisible()
})
