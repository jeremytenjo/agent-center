import { conversationBackground } from './utils/conversationBackground'
import {
  stubApi as mockApi,
  expectEveryRequestMocked,
  phoneEmailBadgeResponse,
} from './utils/stubApi'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'
import type { ReactNode } from 'react'

import { PhoneProjectShell } from '../../src/app/shells/PhoneLayout/PhoneProjectShell'
import { resetHostCapabilities } from '../../src/utils/host/host/hostCapabilities'
import { AgentSidebar } from '../../src/pages/AgentCenterPage/AgentSidebar/AgentSidebar'
import { phoneCapabilities } from '../../src/modules/phoneAccess/core/phoneCapabilities/phoneCapabilities'

/**
 * A project's conversations on a phone are the desktop rail in the phone
 * layout. Each scenario runs on a desktop window and on a phone-sized screen.
 */

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  window.location.hash = '#/'
  resetHostCapabilities()
})

afterEach(async () => {
  vi.unstubAllGlobals()
  window.location.hash = ''
  resetHostCapabilities()
  await page.viewport(1280, 800)
})

const conversation = (props: { id: string; title: string; pinnedAt?: string }) => ({
  id: props.id,
  typeId: 'task',
  typeName: 'Task',
  typeBuiltIn: true,
  title: props.title,
  modelId: 'claude-opus-5-5',
  effort: 'medium',
  workspaceId: 'main',
  messageCount: 1,
  lastActivityAt: '2026-12-20T10:00:00.000Z',
  createdAt: '2026-12-20T09:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  ...(props.pinnedAt ? { pinnedAt: props.pinnedAt } : {}),
})

type Call = { method: string; path: string; body: unknown }

const feature = {
  id: 'project-onboarding',
  title: 'In-thread project onboarding',
  description: 'Onboard projects inside the setup conversation.',
  status: 'verified',
  tags: [],
  taskProgress: { total: 1, verified: 1 },
  blockerCount: 1,
  agentCount: 0,
  activeAgentName: null,
  agents: [],
  updatedAt: '2026-12-20T08:00:00.000Z',
}

function stubApi(
  props: { gateway?: boolean; features?: unknown[]; scheduled?: boolean } = {},
) {
  const calls: Call[] = []
  let archived = false
  let jobDeleted = false
  mockApi(async ({ url: input, init }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const background = conversationBackground(input)
    if (background) return background
    const url = new URL(String(input), 'http://localhost')
    calls.push({
      method: init?.method ?? 'GET',
      path: url.pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    if (url.pathname === '/gateway/capabilities')
      return props.gateway
        ? Response.json(phoneCapabilities())
        : new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
    if (url.pathname === '/api/health') return Response.json({ root: '/work' })
    if (url.pathname === '/api/agent-conversations/c-1/inbox')
      return Response.json({ ok: true })
    if (url.pathname === '/api/identity')
      return Response.json({ identity: { handle: 'Sam Reviewer' } })
    if (url.pathname === '/api/features/project-onboarding/archive') {
      archived = true
      return Response.json({ featureId: 'project-onboarding', status: 'archived' })
    }
    if (url.pathname === '/api/agents/search')
      return Response.json({ results: [], conversationResults: [] })
    if (url.pathname === '/api/agents/sidebar')
      return Response.json({
        features: archived ? [] : (props.features ?? []),
        agentConversations: {
          groups: [
            {
              typeId: 'task',
              typeName: 'Task',
              archived: false,
              conversations: [
                conversation({ id: 'c-1', title: 'Fix the checkout bug' }),
                conversation({
                  id: 'c-2',
                  title: 'Weekly release notes',
                  pinnedAt: '2026-12-19T10:00:00.000Z',
                }),
              ],
            },
            ...(props.scheduled
              ? [
                  {
                    typeId: 'scheduled',
                    typeName: 'Scheduled',
                    archived: false,
                    conversations: [
                      {
                        ...conversation({ id: 'c-3', title: 'Nightly deps check' }),
                        typeId: 'scheduled',
                        typeName: 'Scheduled',
                      },
                    ],
                  },
                ]
              : []),
          ],
        },
      })
    if (props.scheduled && url.pathname === '/api/agent-conversations/c-3')
      return Response.json({
        conversation: {
          ...conversation({ id: 'c-3', title: 'Nightly deps check' }),
          typeId: 'scheduled',
          typeName: 'Scheduled',
          typeBuiltIn: true,
          subject: { kind: 'scheduled', agentId: 'nightly-deps', purpose: 'run' },
          messages: [],
        },
      })
    if (props.scheduled && url.pathname === '/api/scheduled-agents/setups/c-3')
      return Response.json({ agentId: 'nightly-deps' })
    if (props.scheduled && url.pathname === '/api/scheduled-agents/nightly-deps') {
      if (init?.method === 'DELETE') {
        jobDeleted = true
        return Response.json({ committed: true })
      }
      return Response.json({
        id: 'nightly-deps',
        folder: 'scheduled-agents/nightly-deps',
        runs: [],
        ...(jobDeleted
          ? { state: 'waiting' }
          : {
              state: 'on',
              schedule: { title: 'Every day at 4:00 AM', cron: '0 4 * * *' },
              nextAt: '2026-12-28T09:00:00.000Z',
            }),
      })
    }
    if (url.pathname === '/api/agent-conversations/c-1')
      return Response.json({
        conversation: {
          ...conversation({ id: 'c-1', title: 'Fix the checkout bug' }),
          messages: [
            {
              id: 'm-1',
              role: 'agent',
              text: 'The checkout total is fixed.',
              createdAt: '2026-12-20T10:00:00.000Z',
            },
          ],
        },
      })
    if (url.pathname === '/api/agent-models') return Response.json({ models: [] })
    if (url.pathname === '/api/project/config')
      return Response.json({
        source: 'config',
        diagnostics: [],
        config: { preview: {} },
      })
    if (url.pathname === '/api/project/git-checkout')
      return Response.json({ isRepo: true })
    if (url.pathname === '/api/agent-types') return Response.json({ types: [] })
  })
  return { calls }
}

const tree = (node: ReactNode) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{node}</SWRConfig>
)

const shells = [
  {
    name: 'desktop',
    render: async () => {
      await page.viewport(1280, 800)
      return render(tree(<AgentSidebar />))
    },
  },
  {
    name: 'phone',
    render: async () => {
      await page.viewport(390, 844)
      return render(
        tree(
          <PhoneProjectShell section='chat' rail={<AgentSidebar docked />}>
            <p>Project page</p>
          </PhoneProjectShell>,
        ),
      )
    },
  },
]

describe.each(shells)('$name conversations', (shell) => {
  test('search and conversation results support arrow navigation and Enter', async () => {
    stubApi()
    const screen = await shell.render()
    const search = screen.getByRole('searchbox', { name: 'Search conversations' })
    await expect.element(screen.getByText('Weekly release notes')).toBeVisible()
    await userEvent.type(search, 'checkout')
    const result = screen.getByRole('button', { name: /Fix the checkout bug/ })
    await expect.element(result).toBeVisible()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(result).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(search).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect.element(screen.getByText('The checkout total is fixed.')).toBeVisible()
  })

  test('pinned conversations sit in their own section above the rest', async () => {
    stubApi()
    const screen = await shell.render()
    await expect.element(screen.getByText('Weekly release notes')).toBeVisible()
    await expect.element(screen.getByText('Pinned', { exact: true })).toBeVisible()
    const titles = screen
      .getByText(/Fix the checkout bug|Weekly release notes/)
      .elements()
      .map((element) => element.textContent)
    expect(titles[0]).toBe('Weekly release notes')
  })

  test('opening a conversation shows it with its reply box', async () => {
    stubApi()
    const screen = await shell.render()
    await screen.getByText('Fix the checkout bug').click()
    await expect.poll(() => window.location.hash).toContain('conversation=c-1')
    await expect.element(screen.getByText('The checkout total is fixed.')).toBeVisible()
    await expect.element(screen.getByRole('textbox').first()).toBeVisible()
    if (shell.name === 'phone')
      expect(
        screen.getByRole('navigation', { name: 'Main navigation' }).query(),
      ).toBeNull()
  })

  test('going back in the browser closes the open conversation', async () => {
    stubApi()
    const screen = await shell.render()
    await screen.getByText('Fix the checkout bug').click()
    await expect.element(screen.getByText('The checkout total is fixed.')).toBeVisible()
    history.back()
    await expect.poll(() => window.location.hash).not.toContain('conversation=')
    await expect.element(screen.getByText('Weekly release notes')).toBeVisible()
    expect(screen.getByText('The checkout total is fixed.').query()).toBeNull()
  })

  test('pinning from a row pins the conversation', async () => {
    const api = stubApi()
    const screen = await shell.render()
    await expect.element(screen.getByText('Fix the checkout bug')).toBeVisible()
    await screen.getByRole('button', { name: 'Pin conversation' }).first().click()
    await vi.waitFor(() =>
      expect(
        api.calls.find(
          (call) =>
            call.method === 'POST' && call.path === '/api/agent-conversations/c-1/inbox',
        )?.body,
      ).toMatchObject({ action: 'pin' }),
    )
  })

  test('Scheduled agents stay out of All agents and have their own button', async () => {
    stubApi({ scheduled: true })
    const screen = await shell.render()
    await expect.element(screen.getByText('Fix the checkout bug')).toBeVisible()
    expect(screen.getByText('Nightly deps check').query()).toBeNull()
    const scheduled = screen.getByRole('button', {
      name: 'Scheduled agents, 1 conversation',
    })
    await userEvent.click(scheduled)
    await expect.element(scheduled).toHaveAttribute('aria-pressed', 'true')
    await expect.element(screen.getByText('Nightly deps check')).toBeVisible()
    expect(screen.getByText('Fix the checkout bug').query()).toBeNull()
    await userEvent.click(scheduled)
    await expect.element(screen.getByText('Fix the checkout bug')).toBeVisible()
  })

  test('the Scheduled button explains how to add scheduled agents when there are none', async () => {
    stubApi()
    const screen = await shell.render()
    await expect.element(screen.getByText('Fix the checkout bug')).toBeVisible()
    const scheduled = screen.getByRole('button', {
      name: 'Scheduled agents, 0 conversations',
    })
    await userEvent.click(scheduled)
    await expect.element(scheduled).toHaveAttribute('aria-pressed', 'true')
    await expect.element(screen.getByText('No scheduled agents')).toBeVisible()
    await expect
      .element(screen.getByText(/Scheduled agent type.*Content Studio scheduler/))
      .toBeVisible()
    expect(screen.getByText('Fix the checkout bug').query()).toBeNull()
  })

  test('only Scheduled conversations offer to delete a scheduled job', async () => {
    stubApi({ scheduled: true })
    const screen = await shell.render()
    await userEvent.click(screen.getByText('Fix the checkout bug'))
    await userEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    await expect
      .element(screen.getByRole('menuitem', { name: 'Delete conversation' }))
      .toBeVisible()
    expect(
      screen.getByRole('menuitem', { name: 'Delete scheduled job' }).query(),
    ).toBeNull()
  })

  test('a Scheduled conversation offers to delete its scheduled job', async () => {
    const api = stubApi({ scheduled: true })
    const screen = await shell.render()
    await expect.element(screen.getByText('Fix the checkout bug')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /^Scheduled agents/ }))
    await userEvent.click(screen.getByText('Nightly deps check'))
    await expect.element(screen.getByText('Every day at 4:00 AM')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete scheduled job' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete scheduled job' }))
    await expect.poll(() => screen.getByRole('dialog').query()).toBeNull()
    expect(
      api.calls.some(
        (call) =>
          call.method === 'DELETE' && call.path === '/api/scheduled-agents/nightly-deps',
      ),
    ).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    await expect
      .element(screen.getByRole('menuitem', { name: 'Delete conversation' }))
      .toBeVisible()
    expect(
      screen.getByRole('menuitem', { name: 'Delete scheduled job' }).query(),
    ).toBeNull()
  })

  test('archiving a feature from its row records the reason and drops the row', async () => {
    const api = stubApi({ features: [feature] })
    const screen = await shell.render()
    await expect.element(screen.getByText('In-thread project onboarding')).toBeVisible()
    await screen.getByRole('button', { name: 'Archive feature' }).click()
    const dialog = screen.getByRole('dialog', { name: 'Archive feature' })
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog.getByRole('button', { name: 'Archive' })).toBeDisabled()
    await dialog.getByRole('textbox', { name: 'Reason' }).fill('Superseded by setup v2')
    await dialog.getByRole('button', { name: 'Archive' }).click()
    await vi.waitFor(() =>
      expect(
        api.calls.find(
          (call) =>
            call.method === 'POST' &&
            call.path === '/api/features/project-onboarding/archive',
        )?.body,
      ).toEqual({ by: 'Sam Reviewer', reason: 'Superseded by setup v2' }),
    )
    await expect
      .poll(() => screen.getByText('In-thread project onboarding').query())
      .toBeNull()
  })
})

test('behind the phone gateway the rail offers what the desktop rail does', async () => {
  stubApi({ gateway: true })
  await page.viewport(390, 844)
  const screen = await render(
    tree(
      <PhoneProjectShell section='chat' rail={<AgentSidebar docked />}>
        <p>Project page</p>
      </PhoneProjectShell>,
    ),
  )
  await expect.element(screen.getByText('Fix the checkout bug')).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'New Agent' })).toBeVisible()
  // A paired phone has every capability, provider accounts included.
  await expect
    .element(screen.getByRole('link', { name: 'AI provider settings' }))
    .toBeVisible()
})

test('on a phone, a conversation the rail restores opens full screen', async () => {
  stubApi()
  sessionStorage.setItem('ac:agent-selected-conversation', 'c-1')
  await page.viewport(390, 844)
  const screen = await render(
    tree(
      <PhoneProjectShell section='chat' rail={<AgentSidebar docked />}>
        <p>Project page</p>
      </PhoneProjectShell>,
    ),
  )
  await expect.element(screen.getByText('The checkout total is fixed.')).toBeVisible()
  expect(window.location.hash).toContain('conversation=c-1')
  await expect
    .poll(() => screen.getByRole('navigation', { name: 'Main navigation' }).query())
    .toBeNull()
})

test('on a phone, the chat list scrolls under the floating header and its sections', async () => {
  stubApi()
  await page.viewport(390, 844)
  const screen = await render(
    tree(
      <PhoneProjectShell section='chat' rail={<AgentSidebar docked />}>
        <p>Project page</p>
      </PhoneProjectShell>,
    ),
  )
  await expect.element(screen.getByText('Fix the checkout bug')).toBeVisible()
  const header = screen.getByRole('banner').element()
  // The sections float inside the header.
  expect(header.contains(screen.getByRole('tab', { name: 'Chat' }).element())).toBe(true)
  const rail = document.getElementById('agent-sidebar')!
  expect(getComputedStyle(rail).overflowY).toBe('auto')
  expect(rail.getBoundingClientRect().top).toBe(0)
  await expect
    .poll(() => parseFloat(getComputedStyle(rail).paddingTop))
    .toBeGreaterThan(header.getBoundingClientRect().height)
  const nav = screen.getByRole('navigation', { name: 'Main navigation' }).element()
  expect(parseFloat(getComputedStyle(rail).paddingBottom)).toBeGreaterThan(
    nav.getBoundingClientRect().height,
  )
})

afterEach(expectEveryRequestMocked)
