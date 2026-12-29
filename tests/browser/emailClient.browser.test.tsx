import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { userEvent } from 'vitest/browser'

import { EmailClient } from '../../src/modules/email/ui/EmailClient/EmailClient'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubEmailApi() {
  const fetch = mockApi(async ({ url: input, init }) => {
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    if (path === '/api/email/contact-photos') return Response.json({ emails: [] })
    if (path === '/api/email/contacts')
      return Response.json({ contacts: [], status: 'ok' })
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
            participants: ['Jordan Kim <jordan@acme.dev>', 'Riley Park <riley@acme.dev>'],
            date: 'Thu, 17 Dec 2026 11:00:00 +0000',
            messageCount: 2,
            unread: false,
            starred: true,
            labelIds: ['INBOX', 'STARRED'],
          },
        ],
      })
    }
    if (path === '/api/email/threads/thread-2')
      return Response.json({
        messages: [
          {
            id: 'msg-t2-1',
            threadId: 'thread-2',
            from: 'Jordan Kim <jordan@acme.dev>',
            to: 'alex@acme.dev',
            cc: 'Riley Park <riley@acme.dev>',
            subject: 'Design review notes',
            date: 'Thu, 17 Dec 2026 11:00:00 +0000',
            snippet: 'Shared the updated Figma links.',
            body: 'Shared the updated Figma links.',
            labelIds: ['INBOX', 'STARRED'],
            attachments: [],
          },
        ],
      })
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
            attachments: [{ filename: 'notes.txt', mimeType: 'text/plain', size: 12 }],
          },
          {
            id: 'msg-2',
            threadId: 'thread-1',
            from: 'Alex Rivera <alex@acme.dev>',
            to: 'sam@acme.dev',
            subject: 'Q4 launch checklist',
            date: 'Fri, 18 Dec 2026 15:00:00 +0000',
            snippet: 'Release notes checked.',
            body: 'Release notes checked.',
            html: '<div dir="ltr">Release notes checked.</div><blockquote type="cite">Earlier thread</blockquote>',
            labelIds: ['SENT'],
            attachments: [],
          },
        ],
      })
    }
    if (path === '/api/email/agent-search' && init?.method === 'POST') {
      return Response.json({
        summary: 'Your landlord sent the lease renewal in March.',
        queries: ['from:landlord lease'],
        threads: [
          {
            id: 'thread-9',
            subject: 'Lease renewal 2027',
            snippet: 'Please sign the attached lease.',
            from: 'Pat Landlord <pat@rentals.dev>',
            to: 'alex@acme.dev',
            date: 'Mon, 16 Mar 2026 09:00:00 +0000',
            messageCount: 1,
            unread: false,
            starred: false,
            labelIds: [],
            reason: 'The renewal lease, with the signing deadline.',
          },
        ],
      })
    }
    if (path === '/api/email/threads/thread-9') {
      return Response.json({
        messages: [
          {
            id: 'msg-9',
            threadId: 'thread-9',
            from: 'Pat Landlord <pat@rentals.dev>',
            to: 'alex@acme.dev',
            subject: 'Lease renewal 2027',
            date: 'Mon, 16 Mar 2026 09:00:00 +0000',
            snippet: 'Please sign the attached lease.',
            body: 'Please sign the attached lease by April 1.',
            labelIds: [],
            attachments: [],
          },
        ],
      })
    }
    if (path.includes('/attachments/')) {
      return new Response('Release notes', {
        headers: { 'content-type': 'application/octet-stream' },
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
    if (path === '/api/email/send' && init?.method === 'POST') {
      return Response.json({ sent: true, id: 'msg-fwd' })
    }
  })

  return { fetch }
}

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

test('EmailClient opens the default connected account inbox, replies, and archives threads', async () => {
  const { fetch } = stubEmailApi()
  const screen = await render(withCache(<EmailClient />))

  await expect.element(screen.getByText('Q4 launch checklist')).toBeVisible()
  await expect.element(screen.getByText('Design review notes')).toBeVisible()
  // A row is titled by everyone in the thread except you.
  await expect.element(screen.getByText('Jordan Kim, Riley Park')).toBeVisible()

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
    .element(screen.getByRole('button', { name: 'Show quoted text' }).first())
    .toBeVisible()

  // Verify outgoing vs incoming chat bubble directions
  const outgoingBubble = screen.container.querySelector('[data-direction="outgoing"]')
  const incomingBubble = screen.container.querySelector('[data-direction="incoming"]')
  expect(outgoingBubble?.textContent).toContain('How are we looking for tomorrow?')
  expect(incomingBubble?.textContent).toContain('Everything is ready for tomorrow.')

  // A sent HTML email is a full-width card under its sender's name, like a
  // received one, with the quoted thread folded away.
  const sentCard = [
    ...screen.container.querySelectorAll('[data-direction="outgoing"]'),
  ].find((element) => element.querySelector('iframe'))
  expect(sentCard?.className).toContain('w-full')
  expect(sentCard?.className).not.toContain('bg-info')
  const sentDoc = sentCard?.querySelector('iframe')?.getAttribute('srcdoc') ?? ''
  expect(sentDoc).toContain('Release notes checked.')
  expect(sentDoc).not.toContain('Earlier thread')
  // Plain HTML renders dark, on the card, in the app's text color.
  expect(sentDoc).toContain('background: transparent')
  expect(sentCard?.previousElementSibling?.textContent).toContain('Alex Rivera')

  // A plain-text sent message gets the same dark card, sender and time above.
  const plainSent = [
    ...screen.container.querySelectorAll('[data-direction="outgoing"]'),
  ].find((element) => element.textContent?.includes('How are we looking for tomorrow?'))
  expect(plainSent?.className).toContain('w-full')
  expect(plainSent?.querySelector('.bg-white')).toBeNull()
  expect(plainSent?.textContent).toContain('How are we looking for tomorrow?')
  expect(plainSent?.previousElementSibling?.textContent).toContain('Alex Rivera')
  expect(plainSent?.previousElementSibling?.textContent).toMatch(/Dec 18|\d:\d\d/)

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

test('the message list width resizes with its handle and is remembered', async () => {
  stubEmailApi()
  const screen = await render(withCache(<EmailClient />))
  await expect.element(screen.getByText('Q4 launch checklist')).toBeVisible()

  const handle = screen.getByRole('separator', { name: 'Resize the message list' })
  await expect.element(handle).toHaveAttribute('aria-valuenow', '384')
  ;(handle.element() as HTMLElement).focus()
  await userEvent.keyboard('{ArrowRight}{ArrowRight}')
  await expect.element(handle).toHaveAttribute('aria-valuenow', '416')
  await userEvent.keyboard('{Home}')
  await expect.element(handle).toHaveAttribute('aria-valuenow', '260')
  expect(localStorage.getItem('agent-center:email-list-width')).toBe('260')
})

test('Escape in an attachment preview closes only the preview, not the open email', async () => {
  const { fetch } = stubEmailApi()
  const screen = await render(withCache(<EmailClient />))
  await screen.getByText('Q4 launch checklist').click()
  const body = screen.getByText(
    'Everything is ready for tomorrow. Can you double-check the release notes?',
  )
  await expect.element(body).toBeVisible()

  await screen.getByRole('button', { name: 'Preview notes.txt' }).click()
  const dialog = screen.getByRole('dialog', { name: 'notes.txt' })
  await expect.element(dialog.getByText('Release notes')).toBeVisible()

  // Shortcuts belong to the preview while it is open.
  await userEvent.keyboard('e')
  await userEvent.keyboard('{Escape}')
  await expect.element(dialog).not.toBeInTheDocument()
  await expect.element(body).toBeVisible()
  expect(fetch.mock.calls.some(([input]) => String(input).endsWith('/archive'))).toBe(
    false,
  )
})

test('asking the agent finds mail in plain language and opens a pick outside the folder', async () => {
  const { fetch } = stubEmailApi()
  const screen = await render(withCache(<EmailClient />))
  await expect.element(screen.getByText('Q4 launch checklist')).toBeVisible()

  await screen
    .getByRole('searchbox', { name: 'Search mail' })
    .fill('the lease my landlord sent')
  await screen.getByRole('button', { name: /Ask the agent/ }).click()
  const answer = screen.getByRole('region', { name: 'Agent answer' })
  await expect
    .element(answer.getByText('Your landlord sent the lease renewal in March.'))
    .toBeVisible()
  await expect
    .element(answer.getByText('The renewal lease, with the signing deadline.'))
    .toBeVisible()
  const askCall = fetch.mock.calls.find(
    ([input]) => String(input) === '/api/email/agent-search',
  )
  expect(JSON.parse(String(askCall?.[1]?.body))).toEqual({
    accountId: 'work-gmail',
    request: 'the lease my landlord sent',
  })

  // The pick is not in the inbox list, but it still opens in the reading pane.
  await answer.getByRole('button', { name: /Lease renewal 2027/ }).click()
  await expect
    .element(screen.getByText('Please sign the attached lease by April 1.'))
    .toBeVisible()

  // A query the agent ran becomes a keyword search of the list.
  await answer.getByRole('button', { name: 'Search for from:landlord lease' }).click()
  await expect
    .element(screen.getByRole('region', { name: 'Agent answer' }))
    .not.toBeInTheDocument()
  await vi.waitFor(() => {
    expect(
      fetch.mock.calls.some(([input]) =>
        String(input).includes('q=from%3Alandlord+lease'),
      ),
    ).toBe(true)
  })
})

test('reply composer defaults to Reply all and preserves explicit Reply on reopening', async () => {
  const { fetch } = stubEmailApi()
  const first = await render(withCache(<EmailClient />))
  await first.getByText('Design review notes').click()
  await expect
    .element(first.getByRole('button', { name: 'Reply options (Reply all)' }))
    .toBeVisible()
  await first.getByText(/^To Jordan Kim.*Cc 1/).click()
  await expect
    .element(first.getByText('Riley Park <riley@acme.dev>', { exact: true }))
    .toBeVisible()
  await first.getByRole('button', { name: 'Reply options (Reply all)' }).click()
  await first.getByRole('menuitemradio', { name: /^Reply Jordan Kim/ }).click()
  await first
    .getByRole('textbox', { name: 'Reply message' })
    .fill('Quick side note just for you.')
  await first.unmount()

  const reopened = await render(withCache(<EmailClient />))
  await reopened.getByText('Design review notes').click()
  await expect
    .element(reopened.getByRole('button', { name: 'Reply options (Reply)' }))
    .toBeVisible()
  await reopened.getByRole('button', { name: 'Send reply' }).click()
  await vi.waitFor(() => {
    const replyCall = fetch.mock.calls.find(
      ([input, init]) =>
        String(input) === '/api/email/threads/thread-2/reply' && init?.method === 'POST',
    )
    expect(JSON.parse(String(replyCall?.[1]?.body))).toMatchObject({
      accountId: 'work-gmail',
      body: 'Quick side note just for you.',
      replyAll: false,
      reviewedTarget: {
        to: 'Jordan Kim <jordan@acme.dev>',
        cc: '',
      },
    })
  })
})

test('thread header three-dot menu holds Forward, Mark as unread, and Delete', async () => {
  const { fetch } = stubEmailApi()
  const screen = await render(withCache(<EmailClient />))

  await screen.getByText('Design review notes').click()
  const threadRegion = screen.getByRole('region', { name: 'Email thread' })

  await expect
    .element(threadRegion.getByRole('button', { name: 'Delete', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(threadRegion.getByRole('button', { name: 'Mark as unread', exact: true }))
    .not.toBeInTheDocument()

  await threadRegion.getByRole('button', { name: 'More actions', exact: true }).click()
  await expect.element(screen.getByRole('menuitem', { name: 'Forward' })).toBeVisible()
  await expect
    .element(screen.getByRole('menuitem', { name: /Mark as unread/ }))
    .toBeVisible()
  await expect.element(screen.getByRole('menuitem', { name: /Delete/ })).toBeVisible()

  await screen.getByRole('menuitem', { name: 'Forward' }).click()
  const dialog = screen.getByRole('dialog', { name: 'Forward email' })
  await expect.element(dialog).toBeVisible()
  await expect
    .element(dialog.getByRole('textbox', { name: 'Subject' }))
    .toHaveValue('Fwd: Design review notes')
  const body = dialog.getByRole('textbox', { name: 'Message body' })
  await expect.element(body).toBeVisible()
  const bodyValue = (body.element() as HTMLTextAreaElement).value
  expect(bodyValue).toContain('Forwarded message')
  expect(bodyValue).toContain('Shared the updated Figma links.')

  await dialog.getByRole('combobox', { name: 'To' }).fill('pat@acme.dev')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await vi.waitFor(() => {
    const sendCall = fetch.mock.calls.find(
      ([input, init]) => String(input) === '/api/email/send' && init?.method === 'POST',
    )
    expect(sendCall).toBeTruthy()
    expect(JSON.parse(String(sendCall?.[1]?.body))).toMatchObject({
      accountId: 'work-gmail',
      to: 'pat@acme.dev',
      subject: 'Fwd: Design review notes',
    })
  })
})

test('long thread rows truncate inside the list without horizontal overflow', async () => {
  sessionStorage.clear()
  mockApi(async ({ url: input }) => {
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/email/contact-photos') return Response.json({ emails: [] })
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
            id: 'thread-long',
            subject:
              'Inquiry About Full-Time Openings — Very Long Subject Line That Must Truncate Cleanly',
            snippet:
              'Hello, this is a very long email snippet that should truncate with an ellipsis instead of widening the thread list container.',
            from: 'Social Seed, agency@socialseed.com, manager.on446@teamtommys.com <agency@socialseed.com>',
            to: 'alex@acme.dev',
            date: 'Fri, 18 Dec 2026 14:30:00 +0000',
            messageCount: 3,
            unread: true,
            starred: true,
            labelIds: ['INBOX', 'UNREAD', 'STARRED'],
          },
        ],
      })
    }
    return new Response('Not found', { status: 404 })
  })

  const screen = await render(
    <div style={{ width: 320, height: 600 }}>{withCache(<EmailClient />)}</div>,
  )

  const row = screen.getByRole('button', {
    name: /Inquiry About Full-Time Openings/,
  })
  await expect.element(row).toBeVisible()

  const list = screen.getByRole('list', { name: 'Starred' }).element() as HTMLElement
  const rowEl = row.element() as HTMLElement
  const scrollContainer = list.closest('.overflow-y-auto') as HTMLElement

  expect(scrollContainer).toBeTruthy()
  expect(scrollContainer.scrollWidth).toBeLessThanOrEqual(scrollContainer.clientWidth)
  expect(rowEl.getBoundingClientRect().right).toBeLessThanOrEqual(
    scrollContainer.getBoundingClientRect().right + 1,
  )
})

test('reply composer height can be resized by dragging its top handle and reset on double-click', async () => {
  stubEmailApi()
  const screen = await render(
    <div style={{ width: 960, height: 700 }}>{withCache(<EmailClient />)}</div>,
  )

  await screen.getByRole('button', { name: /Q4 launch checklist/ }).click()
  const textbox = screen.getByRole('textbox', { name: 'Reply message' })
  await expect.element(textbox).toBeVisible()
  const textarea = textbox.element() as HTMLTextAreaElement
  const initialHeight = textarea.getBoundingClientRect().height

  const handle = screen.getByRole('separator', { name: 'Resize reply composer' })
  const handleEl = handle.element() as HTMLElement
  const rect = handleEl.getBoundingClientRect()
  const startY = rect.top + rect.height / 2

  handleEl.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      clientX: rect.left + rect.width / 2,
      clientY: startY,
    }),
  )
  window.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      clientX: rect.left + rect.width / 2,
      clientY: startY - 120,
    }),
  )
  window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))

  await expect
    .poll(() => Math.round(textarea.getBoundingClientRect().height))
    .toBeGreaterThanOrEqual(Math.round(initialHeight) + 100)

  await handle.dblClick()
  await expect.poll(() => textarea.style.height).toBe('')
})

afterEach(expectEveryRequestMocked)
