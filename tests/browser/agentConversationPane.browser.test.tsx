import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { AgentConversationPane } from '../../src/components/AgentConversationPane/AgentConversationPane'
import {
  aiProviderRequiredMessage,
  codexSignInRequiredMessage,
  providerSetupMessage,
} from '../../src/lib/projectSetup/providerSetupSteps'

afterEach(() => vi.unstubAllGlobals())

test.each([
  {
    title: 'Project setup',
    typeId: 'setup-assistant',
    runtimeError: aiProviderRequiredMessage,
    visible: false,
  },
  {
    title: 'Project setup',
    typeId: 'task',
    runtimeError: aiProviderRequiredMessage,
    visible: false,
  },
  {
    title: 'General task',
    typeId: 'task',
    runtimeError: aiProviderRequiredMessage,
    visible: true,
  },
  {
    title: 'Project setup',
    typeId: 'setup-assistant',
    runtimeError: codexSignInRequiredMessage,
    visible: true,
  },
])('renders the runtime alert for $title ($typeId) when expected', async (props) => {
  const setupMessage = {
    id: 'setup-message',
    role: 'agent',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...providerSetupMessage,
  }
  const responses: Record<string, unknown> = {
    '/api/agent-conversations/conversation': {
      conversation: {
        id: 'conversation',
        title: props.title,
        typeId: props.typeId,
        typeName: props.typeId === 'task' ? 'Task' : 'Agent Center Assistant',
        modelId: 'codex',
        effort: 'medium',
        messages: props.title === 'Project setup' ? [setupMessage] : [],
      },
      runtimeError: props.runtimeError,
    },
    '/api/agent-models': { models: [] },
    '/api/project/config': { source: 'config', diagnostics: [], config: { preview: {} } },
    '/api/project/git-checkout': { isRepo: true },
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => Response.json(responses[path] ?? {})),
  )

  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='conversation' />
    </SWRConfig>,
  )

  const alert = screen.getByRole('alert').filter({ hasText: props.runtimeError })
  if (props.visible) {
    await expect.element(alert).toBeVisible()
  } else {
    await expect
      .element(screen.getByRole('button', { name: 'Connect an AI provider' }))
      .toBeVisible()
    await expect
      .element(screen.getByRole('progressbar', { name: 'Setup progress' }))
      .toHaveAttribute('aria-valuetext', '2 of 3 complete')
    await expect.element(alert).not.toBeInTheDocument()
  }
})
