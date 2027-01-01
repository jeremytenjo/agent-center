import { conversationBackground } from './utils/conversationBackground'
import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { AgentConversationPane } from '../../src/modules/conversations/ui/AgentConversationPane/AgentConversationPane'
import { MessageText } from '../../src/modules/conversations/ui/ConversationMessage/MessageText/MessageText'
import { enqueueConversationMessage } from '../../src/modules/conversations/lib/useConversationQueue/useConversationQueue'
import {
  aiProviderRequiredMessage,
  codexSignInRequiredMessage,
  providerSetupMessage,
} from '../../src/modules/projectSetup/core/providerSetupSteps/providerSetupSteps'

afterEach(() => vi.unstubAllGlobals())

test('clicking a PDF link with spaces opens the decoded workspace path', async () => {
  const root = '/Users/me/Dev/app'
  const path = 'jobs/deliverables/Resume - Software Engineer.pdf'
  mockApi(async ({ url }) =>
    url === '/gateway/capabilities'
      ? new Response('<!doctype html>')
      : url === '/api/project/workspaces'
        ? Response.json({ workspaces: [{ path: root, main: true }] })
        : undefined,
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MessageText text={`[PDF](<${root}/${path}>)`} featureId='' agentId={null} />
    </SWRConfig>,
  )
  const link = screen.getByRole('link', { name: 'PDF' })
  await expect.element(link).toHaveAttribute('title', `Open ${path} in the browser panel`)
  const openFile = vi.fn()
  window.addEventListener('workspace-open-file', openFile, { once: true })
  try {
    await link.click()
    expect(openFile).toHaveBeenCalledWith(expect.objectContaining({ detail: { path } }))
  } finally {
    window.removeEventListener('workspace-open-file', openFile)
  }
})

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
  mockApi(async ({ url: path }) =>
    Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path),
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
      .element(screen.getByRole('group', { name: 'How should your agents run?' }))
      .toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: /A subscription/ }))
      .toBeVisible()
    await expect.element(alert).not.toBeInTheDocument()
  }
})

const setupConversation = {
  conversation: {
    id: 'conversation',
    title: 'Project setup',
    typeId: 'setup-assistant',
    typeName: 'Agent Center Assistant',
    modelId: 'deepseek-flash',
    effort: 'medium',
    messages: [],
  },
}

const readyModels = {
  defaultModelId: 'deepseek-flash',
  defaultEffort: 'medium',
  providerDefaults: {},
  typeDefaults: {},
  configuredProviders: ['DeepSeek'],
  models: [
    {
      id: 'deepseek-flash',
      label: 'DeepSeek Flash',
      shortName: 'Flash',
      providerName: 'DeepSeek',
      provider: 'deepseek',
      runtime: 'dsh',
      enabled: true,
      ready: true,
      efforts: ['medium'],
    },
  ],
}

test('a setup step picks on one click and Back returns to the previous step', async () => {
  const responses: Record<string, unknown> = {
    '/api/agent-conversations/conversation': setupConversation,
    '/api/agent-models': { models: [] },
    '/api/project/config': { source: 'config', diagnostics: [], config: { preview: {} } },
    '/api/project/git-checkout': { isRepo: true },
  }
  mockApi(async ({ url: path }) =>
    Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path),
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='conversation' />
    </SWRConfig>,
  )
  await screen.getByRole('button', { name: /An API key/ }).click()
  await expect.element(screen.getByLabelText('DeepSeek API key')).toBeVisible()
  await screen.getByRole('button', { name: 'Back', exact: true }).click()
  await expect
    .element(screen.getByRole('group', { name: 'How should your agents run?' }))
    .toBeVisible()
  await screen.getByRole('button', { name: /A subscription/ }).click()
  await expect
    .element(screen.getByRole('group', { name: 'Which subscription?' }))
    .toBeVisible()
})

test('typing part of a setup option in the composer picks it', async () => {
  const posted: string[] = []
  const responses: Record<string, unknown> = {
    '/api/agent-conversations/conversation': setupConversation,
    '/api/agent-models': readyModels,
    '/api/project/config': { source: 'config', diagnostics: [], config: { preview: {} } },
    '/api/project/git-checkout': { isRepo: false },
  }
  mockApi(async ({ url: path, init }) => {
    if (init?.method === 'POST') posted.push(path)
    if (path === '/api/agent-conversations/conversation/setup-messages')
      return Response.json(setupConversation)
    if (path === '/api/project/git-init') return Response.json({ isRepo: true })
    return Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path)
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='conversation' />
    </SWRConfig>,
  )
  await expect
    .element(screen.getByRole('group', { name: 'Set up Git for this folder?' }))
    .toBeVisible()
  const composer = screen.getByRole('textbox', { name: 'Message this agent' })
  await composer.fill('init')
  await composer.click()
  await userEvent.keyboard('{Enter}')
  await expect.poll(() => posted).toContain('/api/project/git-init')
  expect(posted.some((path) => path.endsWith('/messages'))).toBe(false)
})

test('a first message queued before the pane opens shows with the working state while it sends', async () => {
  const posts: string[] = []
  mockApi(async ({ url: path, init }) => {
    if (init?.method === 'POST' && path.endsWith('/messages')) {
      posts.push(path)
      // The server answers only once the agent has started its turn.
      return new Promise<Response>(() => undefined)
    }
    const responses: Record<string, unknown> = {
      '/api/agent-conversations/first-message': {
        conversation: {
          id: 'first-message',
          typeId: 'task',
          typeName: 'Task',
          modelId: 'deepseek-flash',
          effort: 'medium',
          messages: [],
        },
        busy: false,
      },
      '/api/agent-models': readyModels,
      '/api/project/config': {
        source: 'config',
        diagnostics: [],
        config: { preview: {} },
      },
      '/api/project/git-checkout': { isRepo: true },
    }
    return Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path)
  })
  await enqueueConversationMessage({
    conversationId: 'first-message',
    message: { id: 'queued-first', text: 'Create a logo for this repo', files: [] },
  })

  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='first-message' />
    </SWRConfig>,
  )

  await expect.element(screen.getByText('Create a logo for this repo')).toBeVisible()
  await expect
    .element(screen.getByRole('status').filter({ hasText: /Working/ }))
    .toBeVisible()
  await expect.element(screen.getByText(/1 queued/)).not.toBeInTheDocument()
  expect(posts).toEqual(['/api/agent-conversations/first-message/messages'])
})

test('a message written while the agent works waits in the server queue, where it can be deleted', async () => {
  const requests: { method: string; path: string; body: unknown }[] = []
  let queue: { messages: unknown[]; paused: { reason: string } | null } = {
    messages: [],
    paused: null,
  }
  mockApi(async ({ url: path, init, body }) => {
    const method = init?.method ?? 'GET'
    if (path.startsWith('/api/agent-conversations/busy/queue')) {
      requests.push({ method, path, body })
      if (method === 'POST' && path === '/api/agent-conversations/busy/queue')
        queue = {
          messages: [{ id: 'q-1', text: body.message, attachments: [] }],
          paused: null,
        }
      if (method === 'DELETE') queue = { messages: [], paused: null }
      return Response.json({ ...queue, delivered: false })
    }
    const responses: Record<string, unknown> = {
      '/api/agent-conversations/busy': {
        conversation: {
          id: 'busy',
          typeId: 'task',
          typeName: 'Task',
          modelId: 'deepseek-flash',
          effort: 'medium',
          messages: [],
        },
        busy: true,
        progress: 'Working',
        messageQueue: queue,
      },
      '/api/agent-models': readyModels,
      '/api/project/config': {
        source: 'config',
        diagnostics: [],
        config: { preview: {} },
      },
      '/api/project/git-checkout': { isRepo: true },
    }
    return Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path)
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='busy' />
    </SWRConfig>,
  )
  const composer = screen.getByRole('textbox', { name: 'Message this agent' })
  await composer.fill('Also add tests')
  await composer.click()
  await userEvent.keyboard('{Enter}')

  await expect.element(screen.getByText('1 queued message')).toBeVisible()
  expect(requests[0]).toEqual({
    method: 'POST',
    path: '/api/agent-conversations/busy/queue',
    body: { message: 'Also add tests', attachments: [] },
  })
  await screen.getByRole('button', { name: 'Delete queued message' }).click()
  await expect.element(screen.getByText('1 queued message')).not.toBeInTheDocument()
  expect(requests.at(-1)).toMatchObject({
    method: 'DELETE',
    path: '/api/agent-conversations/busy/queue/q-1',
  })
})

test('a message another device got ahead of is queued by the server, not shown twice', async () => {
  const posts: unknown[] = []
  let queued = false
  mockApi(async ({ url: path, init, body }) => {
    if (init?.method === 'POST' && path === '/api/agent-conversations/raced/messages') {
      posts.push(body)
      queued = true
      return Response.json({ delivered: false, queued: true })
    }
    const responses: Record<string, unknown> = {
      '/api/agent-conversations/raced': {
        conversation: {
          id: 'raced',
          typeId: 'task',
          typeName: 'Task',
          modelId: 'deepseek-flash',
          effort: 'medium',
          messages: [],
        },
        busy: queued,
        messageQueue: {
          messages: queued ? [{ id: 'q-1', text: 'Ship it', attachments: [] }] : [],
          paused: null,
        },
      },
      '/api/agent-models': readyModels,
      '/api/project/config': {
        source: 'config',
        diagnostics: [],
        config: { preview: {} },
      },
      '/api/project/git-checkout': { isRepo: true },
    }
    return Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path)
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='raced' />
    </SWRConfig>,
  )
  const composer = screen.getByRole('textbox', { name: 'Message this agent' })
  await composer.fill('Ship it')
  await composer.click()
  await userEvent.keyboard('{Enter}')
  await expect.element(screen.getByText('1 queued message')).toBeVisible()
  expect(posts).toEqual([{ message: 'Ship it', attachments: [], queueIfBusy: true }])
  // It shows once, in the queue, not also as a sent message in the thread.
  await expect.poll(() => screen.getByText('Ship it').elements().length).toBe(1)
})

test('a paused server queue says so and offers to resume', async () => {
  const resumed: string[] = []
  mockApi(async ({ url: path, init }) => {
    if (
      init?.method === 'POST' &&
      path === '/api/agent-conversations/paused/queue/resume'
    ) {
      resumed.push(path)
      return Response.json({ messages: [], paused: null, delivered: true })
    }
    const responses: Record<string, unknown> = {
      '/api/agent-conversations/paused': {
        conversation: {
          id: 'paused',
          typeId: 'task',
          typeName: 'Task',
          modelId: 'deepseek-flash',
          effort: 'medium',
          messages: [],
        },
        busy: false,
        messageQueue: {
          messages: [{ id: 'q-1', text: 'Run the build', attachments: [] }],
          paused: { reason: 'Stopped' },
        },
      },
      '/api/agent-models': readyModels,
      '/api/project/config': {
        source: 'config',
        diagnostics: [],
        config: { preview: {} },
      },
      '/api/project/git-checkout': { isRepo: true },
    }
    return Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path)
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <AgentConversationPane conversationId='paused' />
    </SWRConfig>,
  )
  await expect.element(screen.getByText('Paused')).toHaveAttribute('title', 'Stopped')
  await screen.getByRole('button', { name: 'Resume' }).click()
  await expect
    .poll(() => resumed)
    .toEqual(['/api/agent-conversations/paused/queue/resume'])
})

test('scrolling up shows a button that returns to the latest message', async () => {
  const messages = Array.from({ length: 40 }, (_, index) => ({
    id: `message-${index}`,
    role: index % 2 ? 'agent' : 'user',
    text: `Message number ${index}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  }))
  const responses: Record<string, unknown> = {
    '/api/agent-conversations/long': {
      conversation: {
        id: 'long',
        typeId: 'task',
        typeName: 'Task',
        modelId: 'deepseek-flash',
        effort: 'medium',
        messages,
      },
      busy: false,
    },
    '/api/agent-models': readyModels,
    '/api/project/config': { source: 'config', diagnostics: [], config: { preview: {} } },
    '/api/project/git-checkout': { isRepo: true },
    '/api/project/workspaces': { workspaces: [] },
  }
  mockApi(async ({ url: path }) =>
    Object.hasOwn(responses, path)
      ? Response.json(responses[path])
      : conversationBackground(path),
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <div className='flex h-[400px] w-[480px] flex-col'>
        <AgentConversationPane conversationId='long' />
      </div>
    </SWRConfig>,
  )
  await expect.element(screen.getByText('Message number 39')).toBeInTheDocument()
  const region = screen.getByRole('region', { name: 'Conversation messages' })
  const button = screen.getByRole('button', { name: 'Scroll to latest message' })
  const distanceFromBottom = (): number => {
    const element = region.element() as HTMLElement
    return element.scrollHeight - element.scrollTop - element.clientHeight
  }
  await expect.poll(distanceFromBottom).toBeLessThan(80)
  await expect.element(button).not.toBeInTheDocument()

  const element = region.element() as HTMLElement
  element.scrollTop = 0
  element.dispatchEvent(new Event('scroll'))
  await expect.element(button).toBeVisible()

  await button.click()
  await expect.element(button).not.toBeInTheDocument()
  await expect.poll(distanceFromBottom).toBeLessThan(80)
})

afterEach(expectEveryRequestMocked)
