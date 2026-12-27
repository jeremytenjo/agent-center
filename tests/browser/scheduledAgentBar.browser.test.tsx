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
  id: 'setup-1',
  state: 'on',
  schedule: { title: 'Weekdays at 9:00', cron: '0 9 * * 1-5' },
  nextAt: '2027-03-11T09:00:00.000Z',
  runs: [
    {
      agentId: 'setup-1',
      conversationId: 'run-1',
      at: '2027-03-10T09:00:00.000Z',
      outcome: 'started',
    },
  ],
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('a Scheduled setup conversation shows its schedule and pauses it', async () => {
  let view = onView
  const fetch = stubApi(({ url, method, body }) => {
    if (url === '/api/scheduled-agents/setup-1' && method === 'GET')
      return Response.json(view)
    if (url === '/api/scheduled-agents/setup-1/paused' && method === 'POST') {
      view = { ...view, state: body.paused ? 'paused' : 'on' }
      return Response.json({ paused: body.paused })
    }
  })
  const screen = await render(
    withCache(<PaneScheduleStrip conversation={conversation()} />),
  )
  await expect.element(screen.getByText('Weekdays at 9:00')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Open last run' }))
    .toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Run now' })).toBeVisible()
  await screen.getByRole('switch', { name: 'Schedule on' }).click()
  await expect.element(screen.getByText('Paused')).toBeVisible()
  expect(
    fetch.mock.calls.some(
      ([path, init]) =>
        path === '/api/scheduled-agents/setup-1/paused' &&
        JSON.parse(String(init?.body)).paused === true,
    ),
  ).toBe(true)
  await screen.getByRole('button', { name: 'Remove' }).click()
  await expect
    .element(screen.getByRole('heading', { name: 'Remove this schedule?' }))
    .toBeVisible()
})

test('before the agent writes a schedule the strip asks for one', async () => {
  stubApi(({ url }) => {
    if (url === '/api/scheduled-agents/setup-1')
      return Response.json({ id: 'setup-1', state: 'waiting', runs: [] })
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

test('a run links back to its schedule and other conversations show nothing', async () => {
  stubApi(() => undefined)
  const run = await render(
    withCache(
      <PaneScheduleStrip
        conversation={conversation({
          id: 'run-1',
          subject: { kind: 'scheduled', agentId: 'setup-1', purpose: 'run' },
        })}
      />,
    ),
  )
  await expect.element(run.getByRole('button', { name: 'Open schedule' })).toBeVisible()
  run.unmount()
  const task = await render(
    withCache(<PaneScheduleStrip conversation={conversation({ typeId: 'task' })} />),
  )
  expect(task.container.textContent).toBe('')
})
