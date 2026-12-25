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

test('no notice shows when nothing is waiting', async () => {
  const screen = await renderPane({})
  await expect.element(screen.getByRole('textbox')).toBeVisible()
  await expect.element(screen.getByText(/waiting to send/)).not.toBeInTheDocument()
})

afterEach(expectEveryRequestMocked)
