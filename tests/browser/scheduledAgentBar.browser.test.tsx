import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { expectEveryRequestMocked, stubApi } from './utils/stubApi'
import { PaneScheduleStrip } from '../../src/modules/conversations/ui/AgentConversationPane/PaneScheduleStrip/PaneScheduleStrip'
import type { AgentConversation } from '../../src/schemas/agentType.schema'
import type { ScheduledAgentView } from '../../src/schemas/scheduledAgent.schema'

afterEach(() => {
  expectEveryRequestMocked()
  vi.unstubAllGlobals()
})

const conversation = (over: Partial<AgentConversation> = {}): AgentConversation => ({
  schemaVersion: 1,
  id: 'setup-1',
  typeId: 'scheduled',
  typeName: 'Scheduled',
  typeBuiltIn: true,
  systemPrompt: 'You are a Scheduled agent.',
  modelId: 'claude-haiku-5-5',
  effort: 'medium',
  agentWorktree: false,
  messages: [],
  createdAt: '2027-03-10T08:00:00.000Z',
  updatedAt: '2027-03-10T08:00:00.000Z',
  ...over,
})

const onView: ScheduledAgentView = {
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

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('a setup conversation shows the schedule of the agent it named and pauses it', async () => {
  let view = onView
  const fetch = stubApi(({ url, method, body }) => {
    if (url === '/api/scheduled-agents/setups/setup-1')
      return Response.json({ agentId: 'deps-check' })
    if (url === '/api/scheduled-agents/deps-check' && method === 'GET')
      return Response.json(view)
    if (url === '/api/scheduled-agents/deps-check/paused' && method === 'POST') {
      view = { ...view, state: body.paused ? 'paused' : 'on' }
      return Response.json({ paused: body.paused })
    }
  })
  const screen = await render(
    withCache(<PaneScheduleStrip conversation={conversation()} />),
  )
  await expect.element(screen.getByText('Weekdays at 9:00')).toBeVisible()
  await expect.element(screen.getByText('scheduled-agents/deps-check')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Open last run' }))
    .toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Run now' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Remove' }).query()).toBeNull()
  await screen.getByRole('switch', { name: 'Schedule on' }).click()
  await expect.element(screen.getByText('Paused on this Mac')).toBeVisible()
  expect(
    fetch.mock.calls.some(
      ([path, init]) =>
        path === '/api/scheduled-agents/deps-check/paused' &&
        JSON.parse(String(init?.body)).paused === true,
    ),
  ).toBe(true)
})

test('before the agent names itself the setup strip asks for a schedule', async () => {
  stubApi(({ url }) => {
    if (url === '/api/scheduled-agents/setups/setup-1')
      return Response.json({ agentId: null })
  })
  const screen = await render(
    withCache(<PaneScheduleStrip conversation={conversation()} />),
  )
  await expect
    .element(
      screen.getByText(
        'Not scheduled yet. Tell the agent how often to run and what to do.',
      ),
    )
    .toBeVisible()
  expect(screen.getByRole('button', { name: 'Run now' }).query()).toBeNull()
})

test('a run shows its agent controls, and other conversations show nothing', async () => {
  stubApi(({ url }) => {
    if (url === '/api/scheduled-agents/deps-check') return Response.json(onView)
  })
  const run = await render(
    withCache(
      <PaneScheduleStrip
        conversation={conversation({
          id: 'run-1',
          subject: { kind: 'scheduled', agentId: 'deps-check', purpose: 'run' },
        })}
      />,
    ),
  )
  await expect.element(run.getByRole('button', { name: 'Run now' })).toBeVisible()
  // This is the last run, so it doesn't link to itself.
  expect(run.getByRole('button', { name: 'Open last run' }).query()).toBeNull()
  run.unmount()
  const task = await render(
    withCache(<PaneScheduleStrip conversation={conversation({ typeId: 'task' })} />),
  )
  expect(task.container.textContent).toBe('')
})
