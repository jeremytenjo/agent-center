import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { PendingActionsPanel } from '../../src/pages/AgentCenterPage/PendingActionsPanel/PendingActionsPanel'
import type { PendingAction } from '../../src/schemas/pendingAction.schema'
import { expectEveryRequestMocked, stubApi } from './utils/stubApi'

const mountPanel = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <PendingActionsPanel featureId='sample-feature' agentId='agent-1' />
    </SWRConfig>,
  )

afterEach(() => vi.unstubAllGlobals())
afterEach(expectEveryRequestMocked)

test('shows pending actions and sends approve or delegate+policy choices', async () => {
  let actions: PendingAction[] = [
    {
      id: 'decision:D-01',
      kind: 'decisions',
      target: 'D-01',
      title: 'Decide D-01: Use SQLite',
      description: 'Store operational state locally.',
      approveLabel: 'Accept',
      rejectLabel: 'Reject',
      canDelegate: true,
      delegated: false,
      agentDecides: false,
    },
  ]
  const calls: { url: string; method: string; body?: unknown }[] = []

  stubApi(async ({ url, method, body }) => {
    calls.push({ url, method, body })
    if (url === '/api/identity')
      return Response.json({
        identity: { name: 'Ada', email: 'ada@example.com', handle: 'ada' },
      })
    if (url === '/gateway/capabilities')
      return Response.json({
        project: ['featureApprovals'],
        personal: [],
      })
    if (url === '/api/features/sample-feature/pending-actions' && method === 'GET')
      return Response.json({ featureId: 'sample-feature', actions })
    if (
      url === '/api/features/sample-feature/pending-actions/decision%3AD-01' &&
      method === 'POST'
    ) {
      actions = [{ ...actions[0], delegated: true }]
      return Response.json({
        featureId: 'sample-feature',
        actionId: 'decision:D-01',
        choice: 'delegate',
        summary: 'ada let the agent decide: Decide D-01: Use SQLite.',
        agentNotified: true,
      })
    }
    if (url === '/api/project/config?workspace=main' && method === 'POST')
      return Response.json({ ok: true, file: 'agent-center.config.ts' })
  })

  const screen = await mountPanel()
  await expect.element(screen.getByText('Decide D-01: Use SQLite')).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Accept' })).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'Reject' })).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Let agent decide' }))
    .toBeVisible()

  await screen.getByRole('button', { name: 'Always let agents decide' }).click()

  await expect
    .element(screen.getByText(/Agents now decide this kind of item in this project/))
    .toBeVisible()

  const postCalls = calls.filter((call) => call.method === 'POST')
  expect(postCalls.map((call) => call.url)).toEqual([
    '/api/features/sample-feature/pending-actions/decision%3AD-01',
    '/api/project/config?workspace=main',
  ])
  expect(postCalls[0].body).toMatchObject({
    choice: 'delegate',
    confirmHuman: true,
    by: 'ada',
    agentId: 'agent-1',
  })
  expect(postCalls[1].body).toEqual({
    features: { autonomy: { decisions: 'agent' } },
  })
})
