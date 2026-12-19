import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { EmailClient } from '../../src/modules/email/ui'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubEmailApi() {
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    if (path === '/api/email/accounts') {
      return Response.json({
        accounts: [
          {
            id: 'work-gmail',
            label: 'alex@acme.dev',
            email: 'alex@acme.dev',
            mode: 'oauth',
            connectedAt: '2026-12-18T10:00:00.000Z',
          },
        ],
        detectedClis: [],
      })
    }
    if (path === '/api/email/threads') {
      return Response.json({
        threads: [
          {
            id: 'thread-1',
            subject: 'Q4 launch checklist',
            snippet: 'Everything is ready for tomorrow.',
            from: 'Sam Lee <sam@acme.dev>',
            to: 'alex@acme.dev',
            date: 'Fri, 18 Dec 2026 14:30:00 +0000',
            messageCount: 1,
            unread: true,
            starred: false,
            labelIds: ['INBOX', 'UNREAD'],
          },
          {
            id: 'thread-2',
            subject: 'Design review notes',
            snippet: 'Shared the updated Figma links.',
            from: 'Jordan Kim <jordan@acme.dev>',
            to: 'alex@acme.dev',
            date: 'Thu, 17 Dec 2026 11:00:00 +0000',
            messageCount: 2,
            unread: false,
            starred: true,
            labelIds: ['INBOX', 'STARRED'],
          },
        ],
      })
    }
    if (path === '/api/email/threads/thread-1') {
      return Response.json({
        messages: [
          {
            id: 'msg-0',
            threadId: 'thread-1',
            from: 'Alex Rivera <alex@acme.dev>',
            to: 'sam@acme.dev',
            subject: 'Q4 launch checklist',
            date: 'Fri, 18 Dec 2026 14:15:00 +0000',
            snippet: 'How are we looking for tomorrow?',
            body: 'How are we looking for tomorrow?',
            labelIds: ['SENT'],
            attachments: [],
          },
          {
            id: 'msg-1',
            threadId: 'thread-1',
            from: 'Sam Lee <sam@acme.dev>',
            to: 'alex@acme.dev',
            subject: 'Q4 launch checklist',
            date: 'Fri, 18 Dec 2026 14:30:00 +0000',
            snippet: 'Everything is ready for tomorrow.',
            body: 'Everything is ready for tomorrow. Can you double-check the release notes?\n\nOn Fri, Dec 18, 2026 at 2:15 PM Alex Rivera wrote:\n> How are we looking for tomorrow?',
            labelIds: ['INBOX', 'UNREAD'],
            attachments: [],
          },
        ],
      })
    }
    if (path.endsWith('/archive') && init?.method === 'POST') {
      return Response.json({ archived: true })
    }
    if (path.endsWith('/trash') && init?.method === 'POST') {
      return Response.json({ trashed: true })
    }
    if (path.endsWith('/labels') && init?.method === 'POST') {
      return Response.json({ updated: true })
    }
    if (path.endsWith('/reply') && init?.method === 'POST') {
      return Response.json({ sent: true, id: 'msg-2' })
    }
    return Response.json({})
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch }
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('EmailClient lists connected accounts, opens inbox, replies, and archives threads', async () => {
  const { fetch } = stubEmailApi()
  const screen = await render(withCache(<EmailClient />))

  await expect.element(screen.getByText('Connected emails')).toBeVisible()
  await screen.getByText('alex@acme.dev').click()

  await expect.element(screen.getByText('Q4 launch checklist')).toBeVisible()
  await expect.element(screen.getByText('Design review notes')).toBeVisible()

  await screen.getByText('Q4 launch checklist').click()
  await expect
    .element(
      screen.getByText(
        'Everything is ready for tomorrow. Can you double-check the release notes?',
      ),
    )
    .toBeVisible()
  await expect.element(screen.getByText('How are we looking for tomorrow?')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Show quoted text' }))
    .toBeVisible()

  // Verify outgoing vs incoming chat bubble directions
  const outgoingBubble = screen.container.querySelector('[data-direction="outgoing"]')
  const incomingBubble = screen.container.querySelector('[data-direction="incoming"]')
  expect(outgoingBubble?.textContent).toContain('How are we looking for tomorrow?')
  expect(incomingBubble?.textContent).toContain('Everything is ready for tomorrow.')

  // Reply directly from the pinned text-message input bar
  await screen
    .getByRole('textbox', { name: 'Reply message' })
    .fill('Looks great, ship it!')
  await screen.getByRole('button', { name: 'Send reply' }).click()
  await vi.waitFor(() => {
    const replyCall = fetch.mock.calls.find(
      ([input, init]) =>
        String(input) === '/api/email/threads/thread-1/reply' && init?.method === 'POST',
    )
    expect(replyCall).toBeTruthy()
  })

  // Archive the thread
  await screen.getByRole('button', { name: 'Archive', exact: true }).click()
  await vi.waitFor(() => {
    const archiveCall = fetch.mock.calls.find(
      ([input, init]) =>
        String(input) === '/api/email/threads/thread-1/archive' &&
        init?.method === 'POST',
    )
    expect(archiveCall).toBeTruthy()
  })
})
