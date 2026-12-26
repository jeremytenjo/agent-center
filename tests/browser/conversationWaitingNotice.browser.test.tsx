import { conversationBackground } from './utils/conversationBackground'
import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { AgentConversationPane } from '../../src/modules/conversations/ui/AgentConversationPane/AgentConversationPane'

afterEach(() => vi.unstubAllGlobals())

const renderPane = async (inspection: Record<string, unknown>) => {
  const responses: Record<string, unknown> = {
    '/api/agent-conversations/waiting': {
      conversation: {
        id: 'waiting',
        typeId: 'task',
        typeName: 'Task',
        modelId: 'claude-opus-5-5',
        effort: 'medium',
        messages: [],
      },
      busy: false,
      ...inspection,
    },
    '/api/agent-models': { models: [] },
    '/api/project/config': { source: 'config', diagnostics: [], config: { preview: {} } },
    '/api/project/git-checkout': { isRepo: true },
  }
  mockApi(async ({ url: path }) =>
    path === '/gateway/capabilities'
      ? new Response('<!doctype html>')
      : Object.hasOwn(responses, path)
        ? Response.json(responses[path])
        : conversationBackground(path),
  )
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='waiting' />
    </SWRConfig>,
  )
}

test('messages the server holds for a busy shared checkout say why they wait', async () => {
  const screen = await renderPane({
    waitingReason: 'Another agent conversation is using the shared project checkout.',
    queuedCount: 3,
  })
  const notice = screen
    .getByRole('status')
    .filter({ hasText: 'messages waiting to send' })
  await expect.element(notice).toBeVisible()
  await expect.element(notice.getByText('3 messages waiting to send')).toBeVisible()
  await expect
    .element(
      notice.getByText(/Another agent conversation is using the shared project checkout/),
    )
    .toBeVisible()
})

test('the notice links to the conversation holding the checkout', async () => {
  const screen = await renderPane({
    waitingReason: 'Another agent conversation is using the shared project checkout.',
    waitingOnConversationId: 'running',
    queuedCount: 1,
  })
  const notice = screen.getByRole('status').filter({ hasText: 'message waiting to send' })
  await notice.getByRole('button', { name: 'Open running chat' }).click()
  await expect.poll(() => window.location.hash).toContain('conversation=running')
})

test('the notice lets the user continue anyway and sends the queued turn', async () => {
  let continued = false
  mockApi(async ({ url: path, method }) => {
    if (path === '/gateway/capabilities') return new Response('<!doctype html>')
    if (path === '/api/agent-conversations/waiting/continue' && method === 'POST') {
      continued = true
      return Response.json({ delivered: true })
    }
    if (path === '/api/agent-conversations/waiting') {
      return Response.json({
        conversation: {
          id: 'waiting',
          typeId: 'task',
          typeName: 'Task',
          modelId: 'claude-opus-5-5',
          effort: 'medium',
          messages: [],
        },
        busy: continued,
        ...(continued
          ? {}
          : {
              waitingReason:
                'Another agent conversation is using the shared project checkout.',
              waitingOnConversationId: 'running',
              queuedCount: 1,
            }),
      })
    }
    if (path === '/api/agent-models') return Response.json({ models: [] })
    if (path === '/api/project/config')
      return Response.json({ source: 'config', diagnostics: [], config: { preview: {} } })
    if (path === '/api/project/git-checkout') return Response.json({ isRepo: true })
    return conversationBackground(path)
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='waiting' />
    </SWRConfig>,
  )
  const notice = screen.getByRole('status').filter({ hasText: 'message waiting to send' })
  await expect.element(notice).toBeVisible()
  await notice.getByRole('button', { name: 'Continue anyway' }).click()
  await expect.poll(() => continued).toBe(true)
  await expect.element(screen.getByText(/waiting to send/)).not.toBeInTheDocument()
})

test('no notice shows when nothing is waiting', async () => {
  const screen = await renderPane({})
  await expect.element(screen.getByRole('textbox')).toBeVisible()
  await expect.element(screen.getByText(/waiting to send/)).not.toBeInTheDocument()
})

afterEach(expectEveryRequestMocked)
