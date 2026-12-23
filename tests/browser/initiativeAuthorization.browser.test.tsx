import { conversationBackground } from './utils/conversationBackground'
import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { AgentConversationPane } from '../../src/modules/conversations/ui/AgentConversationPane/AgentConversationPane'

const initiativeId = '11111111-1111-4111-8111-111111111111'
const implementationId = '22222222-2222-4222-8222-222222222222'

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as { agentCenterDesktop?: unknown }).agentCenterDesktop
})

const initiative = (status: string) => ({
  id: initiativeId,
  projectId: 'project',
  managerConversationId: 'manager',
  title: 'Speed up queries',
  objective: 'Make the dashboard load under one second.',
  status,
  currentScopeVersion: 1,
  authorizationId: null,
  sourceMessageId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  closedAt: null,
  closedReason: null,
})

const scopeVersion = {
  initiativeId,
  version: 1,
  scope: 'Optimize the dashboard queries.',
  requirements: ['Add indexes'],
  constraints: [],
  acceptanceCriteria: ['Dashboard loads under one second'],
  exclusions: ['No schema redesign'],
  limits: {
    maxConcurrentRuns: 1,
    maxAttemptsPerHandoff: 3,
    maxRevisionCycles: 3,
    maxTotalAttempts: 20,
    maxDurationMinutes: 30,
  },
  reason: null,
  sourceMessageId: null,
  createdBy: { kind: 'conversation', conversationId: 'manager' },
  createdAt: '2026-01-01T00:00:00.000Z',
}

function stubApi(props: {
  builtIn: boolean
  status: string
  messages?: unknown[]
  decisions?: unknown[]
}) {
  const conversation = {
    id: 'manager',
    title: 'Coordinate',
    typeId: 'manager',
    typeName: 'Manager',
    ...(props.builtIn ? { typeBuiltIn: true } : {}),
    modelId: 'claude-haiku-5-5',
    effort: 'medium',
    messages: props.messages ?? [],
  }
  const fetch = mockApi(async ({ url: input }) => {
    const background = conversationBackground(input)
    if (background) return background
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = String(input)
    if (path === '/api/handoffs/handoff')
      return Response.json({ error: { message: 'Unavailable' } }, { status: 404 })
    if (path === '/api/agent-conversations/manager')
      return Response.json({ conversation })
    if (path.startsWith('/api/initiatives?'))
      return Response.json({ initiatives: [initiative(props.status)], nextCursor: null })
    if (path === `/api/initiatives/${initiativeId}`)
      return Response.json({
        initiative: initiative(props.status),
        scopeVersions: [scopeVersion],
        authorizations: [],
        handoffs: [],
      })
    if (path.startsWith('/api/handoffs/decisions?'))
      return Response.json({ clarifications: props.decisions ?? [] })
    if (path === '/api/agent-models') return Response.json({ models: [] })
  })

  return { fetch }
}

const renderPane = () =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='manager' />
    </SWRConfig>,
  )

test('a built-in Manager shows the initiative awaiting authorization and authorizes through the desktop host', async () => {
  stubApi({ builtIn: true, status: 'awaiting_authorization' })
  const controlInitiative = vi.fn(async () => ({ initiative: initiative('authorized') }))
  ;(window as { agentCenterDesktop?: unknown }).agentCenterDesktop = {
    isMac: true,
    controlInitiative,
  }
  const screen = await renderPane()
  const card = screen.getByTestId('initiative-authorization-card')
  await expect.element(card).toBeVisible()
  await expect.element(card.getByText('Speed up queries')).toBeVisible()
  await expect.element(card.getByText('Awaiting authorization')).toBeVisible()
  await expect.element(card.getByText(/30 min per run/)).toBeVisible()

  await card.getByRole('button', { name: 'View complete scope' }).click()
  await expect.element(screen.getByText('No schema redesign')).toBeVisible()
  await expect.element(screen.getByText('Dashboard loads under one second')).toBeVisible()
  await screen.getByRole('button', { name: 'Close' }).click()

  await card.getByRole('button', { name: 'Authorize' }).click()
  expect(controlInitiative).toHaveBeenCalledWith({
    action: 'authorize',
    initiativeId,
    expectedScopeVersion: 1,
  })
})

test('outside the desktop app the card explains where to authorize and offers no action', async () => {
  stubApi({ builtIn: true, status: 'awaiting_authorization' })
  const screen = await renderPane()
  const card = screen.getByTestId('initiative-authorization-card')
  await expect
    .element(card.getByText(/available in the Agent Center desktop app/))
    .toBeVisible()
  await expect
    .element(card.getByRole('button', { name: 'Authorize' }))
    .not.toBeInTheDocument()
})

test('a paused initiative offers resume, revoke, and cancel', async () => {
  stubApi({ builtIn: true, status: 'paused' })
  ;(window as { agentCenterDesktop?: unknown }).agentCenterDesktop = {
    isMac: true,
    controlInitiative: vi.fn(),
  }
  const screen = await renderPane()
  const card = screen.getByTestId('initiative-authorization-card')
  await expect.element(card.getByRole('button', { name: 'Resume' })).toBeVisible()
  await expect.element(card.getByRole('button', { name: 'Revoke' })).toBeVisible()
  await expect
    .element(card.getByRole('button', { name: 'Cancel initiative' }))
    .toBeVisible()
  await expect
    .element(card.getByRole('button', { name: 'Pause' }))
    .not.toBeInTheDocument()
})

test('a legacy custom "manager" conversation gets no initiative card', async () => {
  const { fetch } = stubApi({ builtIn: false, status: 'awaiting_authorization' })
  const screen = await renderPane()
  await expect.element(screen.getByRole('textbox').first()).toBeVisible()
  await expect
    .element(screen.getByTestId('initiative-authorization-card'))
    .not.toBeInTheDocument()
  expect(
    fetch.mock.calls.some(([path]) => String(path).startsWith('/api/initiatives')),
  ).toBe(false)
})

test('handoff messages show their provenance and link to the other conversation', async () => {
  stubApi({
    builtIn: true,
    status: 'completed',
    messages: [
      {
        id: 'report',
        role: 'user',
        text: 'Implementation report for Index events.',
        createdAt: '2026-01-01T00:00:00.000Z',
        handoff: {
          kind: 'report',
          deliveryId: 'delivery',
          runId: 'run',
          handoffId: 'handoff',
          initiativeId,
          revision: 1,
          handoffTitle: 'Index events',
          implementationConversationId: implementationId,
          outcome: 'completed',
        },
      },
    ],
  })
  const screen = await renderPane()
  await expect
    .element(screen.getByText('Implementation report · Index events (completed)'))
    .toBeVisible()
  await screen.getByRole('button', { name: 'Open implementation' }).click()
  expect(window.location.hash).toContain(`conversation=${implementationId}`)
})

const clarificationId = '33333333-3333-4333-8333-333333333333'
const escalated = {
  id: clarificationId,
  initiativeId,
  handoffId: 'handoff',
  runId: 'run',
  revision: 1,
  scopeVersion: 1,
  implementationConversationId: implementationId,
  managerConversationId: 'manager',
  source: 'agent_tool',
  runtimeQuestionId: null,
  question: 'Drop the legacy events table or keep it read-only?',
  options: [],
  context: null,
  status: 'awaiting_user',
  escalation: {
    reason: 'Dropping data is irreversible.',
    recommendation: 'Keep it read-only.',
    alternatives: ['Drop it', 'Keep it read-only'],
    tradeoffs: 'Dropping saves 2 GB.',
    scopeExpansion: false,
    escalatedAt: '2026-01-01T00:00:00.000Z',
  },
  decision: null,
  response: null,
  outcomeNote: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  resolvedAt: null,
}

test('an escalated question shows a decision card that decides through the desktop host', async () => {
  stubApi({ builtIn: true, status: 'completed', decisions: [escalated] })
  const controlInitiative = vi.fn(async () => ({}))
  ;(window as { agentCenterDesktop?: unknown }).agentCenterDesktop = {
    isMac: true,
    controlInitiative,
  }
  const screen = await renderPane()
  const card = screen.getByTestId('clarification-decision-card')
  await expect.element(card.getByText('Decision required')).toBeVisible()
  await expect.element(card.getByText(escalated.question)).toBeVisible()
  await expect.element(card.getByText(/Dropping data is irreversible/)).toBeVisible()
  await expect.element(card.getByText(/Manager recommends/)).toBeVisible()
  const send = card.getByRole('button', { name: 'Send decision' })
  await expect.element(send).toBeDisabled()

  // The card is a named region, and the options are named by the question.
  await expect
    .element(screen.getByRole('region', { name: 'Decision required' }))
    .toBeVisible()
  await expect
    .element(card.getByRole('radiogroup', { name: escalated.question }))
    .toBeVisible()
  // The options are reachable and selectable from the keyboard.
  await card.getByRole('radio', { name: 'Drop it' }).click()
  await userEvent.keyboard('{ArrowDown}')
  await expect
    .element(card.getByRole('radio', { name: 'Keep it read-only' }))
    .toHaveFocus()
  await userEvent.keyboard(' ')
  await expect
    .element(card.getByRole('radio', { name: 'Keep it read-only' }))
    .toBeChecked()
  await card
    .getByRole('textbox', { name: 'Note for the Manager (optional)' })
    .fill('Archive it first.')
  await send.click()
  expect(controlInitiative).toHaveBeenCalledTimes(1)
  expect(controlInitiative).toHaveBeenCalledWith({
    action: 'decide',
    clarificationId,
    choice: 'Keep it read-only',
    note: 'Archive it first.',
  })
})

test('outside the desktop app the decision card offers no way to decide', async () => {
  stubApi({ builtIn: true, status: 'completed', decisions: [escalated] })
  const screen = await renderPane()
  const card = screen.getByTestId('clarification-decision-card')
  await expect
    .element(card.getByText(/Deciding is available in the Agent Center desktop app/))
    .toBeVisible()
  await expect
    .element(card.getByRole('button', { name: 'Send decision' }))
    .not.toBeInTheDocument()
})

test('a question routed to the Manager says where it came from and keeps the full text collapsed', async () => {
  stubApi({
    builtIn: true,
    status: 'completed',
    messages: [
      {
        id: 'question',
        role: 'user',
        text: 'Clarification request: Which index name should I use?',
        createdAt: '2026-01-01T00:00:00.000Z',
        handoff: {
          kind: 'clarification_request',
          stage: 'question',
          deliveryId: 'delivery',
          clarificationId,
          runId: 'run',
          handoffId: 'handoff',
          initiativeId,
          revision: 1,
          handoffTitle: 'Index events',
          implementationConversationId: implementationId,
        },
      },
    ],
  })
  const screen = await renderPane()
  await expect
    .element(
      screen.getByText(
        'Question from the implementation agent · Index events (revision 1)',
      ),
    )
    .toBeVisible()
  await expect.element(screen.getByTestId('handoff-clarification-card')).toBeVisible()
  await expect
    .element(screen.getByText('Full message delivered to the Manager'))
    .toBeVisible()
})

afterEach(expectEveryRequestMocked)
