import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'
import type { ReactNode } from 'react'

import { PhoneGlobalShell } from '../../src/components/PhoneLayout/PhoneGlobalShell'
import { EmailClient } from '../../src/modules/email/ui'
import { EmailPage } from '../../src/pages/EmailPage/EmailPage'

/**
 * Phones run the same app as the desktop: the Email page inside the phone
 * layout. Each scenario here runs on a desktop window and on a phone-sized
 * screen, so a feature that works on one and not the other fails here.
 */

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})

afterEach(async () => {
  vi.unstubAllGlobals()
  window.location.hash = ''
  await page.viewport(1280, 800)
})

const summary = {
  id: 'thread-1',
  subject: 'Lease renewal 2027',
  snippet: 'Please sign by April 1.',
  from: 'Landlord <landlord@example.com>',
  to: 'alex@gmail.com',
  date: 'Fri, 18 Dec 2026 12:00:00 +0000',
  messageCount: 1,
  unread: false,
  starred: false,
  labelIds: ['INBOX'],
}

type Call = { method: string; path: string; search: URLSearchParams; body: unknown }

function stubApi() {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost')
      const path = url.pathname.replace(/^\/personal/, '')
      calls.push({
        method: init?.method ?? 'GET',
        path,
        search: url.searchParams,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      })
      if (path === '/api/email/accounts')
        return Response.json({
          accounts: [
            {
              id: 'work',
              label: 'Work',
              email: 'alex@gmail.com',
              mode: 'oauth',
              connectedAt: '2026-12-18T10:00:00.000Z',
            },
          ],
          detectedClis: [],
        })
      if (path === '/api/email/threads') return Response.json({ threads: [summary] })
      if (path === '/api/email/threads/thread-1')
        return Response.json({
          messages: [
            {
              id: 'message-1',
              threadId: 'thread-1',
              from: summary.from,
              to: summary.to,
              subject: summary.subject,
              date: summary.date,
              snippet: summary.snippet,
              body: 'Please sign the attached lease by April 1.',
              labelIds: ['INBOX'],
              attachments: [],
            },
          ],
        })
      if (path === '/api/email/threads/thread-1/conversation')
        return Response.json({ conversation: { id: 'email-conversation' } })
      if (path === '/api/email/contacts')
        return Response.json({ contacts: [], status: 'ok' })
      if (path === '/api/email/contact-photos') return Response.json({ emails: [] })
      return Response.json({})
    }),
  )
  const posted = (action: string) =>
    calls.find(
      (call) =>
        call.method === 'POST' && call.path === `/api/email/threads/thread-1/${action}`,
    )
  return { calls, posted }
}

const tree = (key: string, node: ReactNode) => (
  <SWRConfig key={key} value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    {node}
  </SWRConfig>
)

type Screen = Awaited<ReturnType<typeof render>>

type Shell = {
  name: string
  renderInbox: () => Promise<Screen>
  /** Renders the inbox and opens thread-1 the way the shell does. */
  openThread: () => Promise<Screen>
  /** Runs one of the thread's actions, wherever the shell puts it. */
  threadAction: (screen: Screen, label: string) => Promise<void>
  /** After archiving from the thread, shows where the shell offers Undo. */
  afterLeavingThread: (screen: Screen) => Promise<void>
  openSearch: (screen: Screen) => Promise<void>
  searchbox: (screen: Screen) => ReturnType<Screen['getByRole']>
}

const openConversation = vi.fn()

/** What the app renders for `#/email` on a phone. */
const phoneEmail = () => (
  <PhoneGlobalShell page='email'>
    <EmailPage
      onNavigate={(to) => {
        window.location.hash = to
      }}
    />
  </PhoneGlobalShell>
)

const shells: Shell[] = [
  {
    name: 'desktop',
    renderInbox: () =>
      render(tree('desktop', <EmailClient onOpenConversation={openConversation} />)),
    openThread: async () => {
      const screen = await render(
        tree('desktop', <EmailClient onOpenConversation={openConversation} />),
      )
      await screen.getByText('Lease renewal 2027').click()
      return screen
    },
    threadAction: async (screen, label) => {
      await screen
        .getByRole('region', { name: 'Email thread' })
        .getByRole('button', { name: label, exact: true })
        .click()
    },
    afterLeavingThread: async () => undefined,
    openSearch: async () => undefined,
    searchbox: (screen) => screen.getByRole('searchbox', { name: 'Search mail' }),
  },
  {
    name: 'phone',
    renderInbox: async () => {
      await page.viewport(390, 844)
      return render(tree('phone', phoneEmail()))
    },
    openThread: async () => {
      await page.viewport(390, 844)
      const screen = await render(tree('phone', phoneEmail()))
      await screen.getByText('Lease renewal 2027').click()
      return screen
    },
    threadAction: async (screen, label) => {
      const region = screen.getByRole('region', { name: 'Email thread' })
      const button = region.getByRole('button', { name: label, exact: true })
      if (button.query()) {
        await button.click()
        return
      }
      await region.getByRole('button', { name: /more/i }).first().click()
      await screen.getByRole('menuitem', { name: label }).click()
    },
    afterLeavingThread: async () => undefined,
    openSearch: async () => undefined,
    searchbox: (screen) => screen.getByRole('searchbox', { name: 'Search mail' }),
  },
]

describe.each(shells)('$name email', (shell) => {
  test('offers every folder and lists it from Gmail', async () => {
    const api = stubApi()
    const screen = await shell.renderInbox()
    await expect.element(screen.getByText('Lease renewal 2027')).toBeVisible()
    const folders = screen.getByRole('group', { name: 'Email folders' })
    for (const name of ['Inbox', 'Unread', 'Starred', 'Sent', 'All'])
      await expect.element(folders.getByRole('button', { name })).toBeVisible()
    await folders.getByRole('button', { name: 'Starred' }).click()
    await vi.waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.path === '/api/email/threads' && call.search.get('folder') === 'starred',
        ),
      ).toBe(true),
    )
  })

  test('reads a thread and stars, marks unread, replies and opens its agent conversation', async () => {
    const api = stubApi()
    openConversation.mockClear()
    const screen = await shell.openThread()
    const thread = screen.getByRole('region', { name: 'Email thread' })
    await expect
      .element(thread.getByText('Please sign the attached lease by April 1.'))
      .toBeVisible()

    await shell.threadAction(screen, 'Star thread')
    await vi.waitFor(() =>
      expect(api.posted('labels')?.body).toMatchObject({ starred: true }),
    )

    await shell.threadAction(screen, 'Mark as unread')
    await vi.waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.path === '/api/email/threads/thread-1/labels' &&
            (call.body as { unread?: boolean }).unread === true,
        ),
      ).toBe(true),
    )

    await thread.getByRole('textbox', { name: 'Reply message' }).fill('Signed, thanks.')
    await thread.getByRole('button', { name: 'Send reply' }).click()
    await vi.waitFor(() =>
      expect(api.posted('reply')?.body).toMatchObject({ body: 'Signed, thanks.' }),
    )

    await shell.threadAction(screen, 'Open agent conversation for this email')
    await vi.waitFor(() => expect(api.posted('conversation')).toBeTruthy())
    if (shell.name === 'desktop')
      expect(openConversation).toHaveBeenCalledWith({
        accountId: 'work',
        threadId: 'thread-1',
        conversationId: 'email-conversation',
      })
    else
      await expect
        .poll(() => window.location.hash)
        .toBe('#/email/work?thread=thread-1&conversation=email-conversation')
  })

  test('archiving a thread offers Undo, which brings it back', async () => {
    const api = stubApi()
    const screen = await shell.openThread()
    await expect
      .element(screen.getByText('Please sign the attached lease by April 1.'))
      .toBeVisible()
    await shell.threadAction(screen, 'Archive')
    await vi.waitFor(() => expect(api.posted('archive')).toBeTruthy())
    await shell.afterLeavingThread(screen)
    await screen.getByRole('button', { name: 'Undo' }).click()
    await vi.waitFor(() => expect(api.posted('unarchive')).toBeTruthy())
  })

  test('deleting a thread offers Undo, which takes it out of Trash', async () => {
    const api = stubApi()
    const screen = await shell.openThread()
    await expect
      .element(screen.getByText('Please sign the attached lease by April 1.'))
      .toBeVisible()
    await shell.threadAction(screen, 'Delete')
    await vi.waitFor(() => expect(api.posted('trash')).toBeTruthy())
    await shell.afterLeavingThread(screen)
    await screen.getByRole('button', { name: 'Undo' }).click()
    await vi.waitFor(() => expect(api.posted('untrash')).toBeTruthy())
  })

  test('search offers where to search, filters, Gmail results and the agent', async () => {
    const api = stubApi()
    const screen = await shell.renderInbox()
    await expect.element(screen.getByText('Lease renewal 2027')).toBeVisible()
    await shell.openSearch(screen)
    await userEvent.type(shell.searchbox(screen), 'lease')
    await expect.element(screen.getByRole('radio', { name: 'All mail' })).toBeVisible()
    await expect
      .element(
        screen.getByRole('group', { name: 'Search filters' }).getByRole('button', {
          name: 'Attachments',
        }),
      )
      .toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: /Ask the agent/ }))
      .toBeVisible()
    await vi.waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.path === '/api/email/threads' &&
            call.search.get('q') === 'lease' &&
            call.search.get('folder') === 'all',
        ),
      ).toBe(true),
    )
    await expect
      .element(
        screen
          .getByRole('list', { name: 'Search results' })
          .getByText('Lease', { exact: false })
          .first(),
      )
      .toBeVisible()
  })
})
