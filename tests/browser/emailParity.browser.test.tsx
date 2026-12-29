import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'
import type { ReactNode } from 'react'

import { PhoneGlobalShell } from '../../src/app/shells/PhoneLayout/PhoneGlobalShell'
import { EmailOutbox } from '../../src/modules/email/ui/EmailOutbox/EmailOutbox'
import { EmailClient } from '../../src/modules/email/ui/EmailClient/EmailClient'
import { EmailMessageStream } from '../../src/modules/email/ui/EmailMessageStream/EmailMessageStream'
import { formatEmailDate } from '../../src/modules/email/ui/utils/emailApi/emailApi'
import { EmailPage } from '../../src/pages/EmailPage/EmailPage'
import { projectStorageKey } from '../../src/utils/project/projectStorage/projectStorage'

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

const discarded = (calls: Call[]) =>
  calls.some(
    (call) =>
      call.method === 'POST' &&
      (call.body as { action?: string } | undefined)?.action === 'discard',
  )

function stubApi(
  props: {
    outbox?: boolean
    unread?: boolean
    attachments?: boolean
    secondThread?: boolean
    secondStarred?: boolean
    newReplyTarget?: boolean
  } = {},
) {
  const calls: Call[] = []
  let trashed = false
  let sent = false
  let status = 'pending'
  const item = {
    id: 'd5169fb1-973e-4eaa-a297-c0499c9870df',
    label: 'Launch',
    due: Date.now() + 30000,
    seconds: 30,
    status: 'pending',
  }
  mockApi(async ({ url: input, init }) => {
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname.replace(/^\/personal/, '')
    calls.push({
      method: init?.method ?? 'GET',
      path,
      search: url.searchParams,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    if (props.outbox && path === '/api/email/outbox') {
      if (init?.method === 'POST') {
        const { action } = JSON.parse(String(init.body))
        if (action === 'send') {
          status = 'sent'
          return Response.json({})
        }
        if (action === 'discard') {
          status = 'discarded'
          return Response.json({})
        }
        status = 'draft'
        return Response.json({
          draft: {
            kind: 'message',
            input: {
              accountId: 'work',
              to: 'zed@example.com',
              cc: 'cc@example.com',
              bcc: 'bcc@example.com',
              subject: 'Launch',
              body: 'Ship it.',
              attachments: [
                { filename: 'hello.txt', mimeType: 'text/plain', dataBase64: 'SGk=' },
              ],
            },
          },
        })
      }
      return Response.json({
        items: status === 'discarded' ? [] : [{ ...item, status }],
      })
    }
    if (init?.method === 'POST') {
      if (path === '/api/email/threads/thread-1/unarchive')
        return Response.json({ archived: false })
      if (path === '/api/email/threads/thread-1/untrash') {
        trashed = false
        return Response.json({ trashed: false })
      }
      if (/^\/api\/email\/threads\/thread-[12]\/archive$/.test(path))
        return Response.json({ archived: true })
      if (path === '/api/email/threads/thread-1/trash') {
        trashed = true
        return Response.json({ trashed: true })
      }
      if (path === '/api/email/threads/thread-1/reply')
        return Response.json({ sent: true, id: 'msg-3' })
      if (path === '/api/email/threads/thread-1/labels')
        return Response.json({ updated: true })
      if (path === '/api/email/send') {
        sent = true
        return Response.json({ sent: true, id: 'msg-9' })
      }
      if (path === '/api/email/drafts') return Response.json({ draftId: 'draft-1' })
    }
    if (init?.method === 'DELETE' && path === '/api/email/drafts/draft-1')
      return Response.json({ deleted: true })
    if (path === '/api/email/threads/thread-draft/draft')
      return Response.json({
        draftId: 'draft-1',
        to: 'pat@example.com',
        cc: '',
        bcc: '',
        subject: 'Quarterly plan',
        body: 'First pass.',
        attachments: [],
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
          {
            id: 'home',
            label: 'Home',
            email: 'alex@example.net',
            mode: 'oauth',
            connectedAt: '2026-12-18T11:00:00.000Z',
          },
        ],
        detectedClis: [],
      })
    if (path === '/api/email/threads' && url.searchParams.get('folder') === 'drafts')
      return Response.json({
        threads: [
          {
            ...summary,
            id: 'thread-draft',
            subject: 'Quarterly plan',
            from: 'alex@gmail.com',
            labelIds: ['DRAFT'],
            messageCount: 1,
          },
        ],
      })
    if (path === '/api/email/threads')
      return Response.json({
        threads:
          url.searchParams.get('accountId') === 'home'
            ? [{ ...summary, id: 'thread-home', subject: 'Climbing on Saturday' }]
            : [
                ...(sent
                  ? [
                      {
                        ...summary,
                        id: 'msg-9',
                        subject: 'Launch',
                        from: 'alex@gmail.com',
                        to: 'zed@nowhere.test',
                        labelIds: ['SENT'],
                      },
                    ]
                  : []),
                ...(trashed
                  ? []
                  : [{ ...summary, unread: props.unread ?? summary.unread }]),
                ...(props.secondThread
                  ? [
                      {
                        ...summary,
                        id: 'thread-2',
                        subject: 'Board meeting notes',
                        starred: Boolean(props.secondStarred),
                      },
                    ]
                  : []),
              ],
      })
    if (path === '/api/email/threads/thread-2') return Response.json({ messages: [] })
    if (path === '/api/email/threads/thread-1')
      return Response.json({
        messages: [
          {
            id: props.newReplyTarget ? 'message-new' : 'message-1',
            threadId: 'thread-1',
            from: props.newReplyTarget ? 'New sender <new@example.com>' : summary.from,
            to: summary.to,
            subject: summary.subject,
            date: summary.date,
            snippet: summary.snippet,
            body: 'Please sign the attached lease by April 1.',
            labelIds: ['INBOX'],
            attachments: props.attachments
              ? [
                  {
                    filename: 'lease.pdf',
                    mimeType: 'application/octet-stream',
                    size: 12,
                  },
                ]
              : [],
          },
          ...(props.attachments
            ? [
                {
                  id: 'message-2',
                  threadId: 'thread-1',
                  from: summary.to,
                  to: summary.from,
                  subject: summary.subject,
                  date: summary.date,
                  snippet: 'Receipt',
                  body: 'Receipt',
                  labelIds: ['SENT'],
                  attachments: [
                    { filename: 'receipt.txt', mimeType: 'text/plain', size: 14 },
                  ],
                },
              ]
            : []),
        ],
      })
    if (path === '/api/email/threads/thread-1/messages/message-1/attachments/0')
      return new Response('lease bytes')
    if (path === '/api/email/threads/thread-1/messages/message-2/attachments/0')
      return new Response('receipt bytes')
    if (path === '/api/email/threads/thread-1/conversation')
      return Response.json({ conversation: { id: 'email-conversation' } })
    if (path === '/api/email/contacts')
      return Response.json({ contacts: [], status: 'ok' })
    if (path === '/api/email/contact-photos') return Response.json({ emails: [] })
  })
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
  /** Switches to another account with the shell's account switcher. */
  switchAccount: (screen: Screen, name: string) => Promise<void>
  /** Shows the folder choices, wherever the shell puts them. */
  openFolders: (screen: Screen) => Promise<void>
  folder: (screen: Screen, name: string) => ReturnType<Screen['getByRole']>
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
    switchAccount: async (screen, name) => {
      await screen.getByRole('button', { name: 'Work', exact: true }).click()
      await screen.getByRole('menuitem', { name }).click()
    },
    openFolders: async () => undefined,
    folder: (screen, name) =>
      screen.getByRole('group', { name: 'Email folders' }).getByRole('button', { name }),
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
    openSearch: async (screen) => {
      await screen.getByRole('button', { name: 'Search mail' }).click()
    },
    switchAccount: async (screen, name) => {
      await screen.getByRole('button', { name: 'Email account: Work' }).click()
      await screen.getByRole('menuitemradio', { name: new RegExp(`^${name}`) }).click()
    },
    openFolders: async (screen) => {
      await screen.getByRole('button', { name: 'Filter emails' }).click()
    },
    folder: (screen, name) => screen.getByRole('menuitemradio', { name }),
    searchbox: (screen) => screen.getByRole('searchbox', { name: 'Search mail' }),
  },
]

/** Two fingers side by side at a row's center, as `type`. */
function twoFingers(type: string, row: Element) {
  const box = row.getBoundingClientRect()
  const y = box.top + box.height / 2
  const points =
    type === 'touchend'
      ? []
      : [box.left + box.width / 2 - 20, box.left + box.width / 2 + 20].map(
          (x, index) =>
            new Touch({ identifier: index + 1, target: row, clientX: x, clientY: y }),
        )
  row.dispatchEvent(
    new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches: points,
      changedTouches: points,
    }),
  )
}

describe.each(shells)('$name email', (shell) => {
  test('a two-finger drag selects threads on a phone, which archive together', async () => {
    const api = stubApi({ secondThread: true })
    const screen = await shell.renderInbox()
    const first = screen.getByText('Lease renewal 2027')
    const second = screen.getByText('Board meeting notes')
    await expect.element(second).toBeVisible()
    twoFingers('touchstart', first.element())
    twoFingers('touchmove', second.element())
    twoFingers('touchend', second.element())
    if (shell.name === 'desktop') {
      await expect.element(screen.getByRole('checkbox').first()).not.toBeInTheDocument()
      return
    }
    const boxes = screen.getByRole('checkbox')
    await expect.element(boxes.nth(0)).toHaveAttribute('aria-checked', 'true')
    await expect.element(boxes.nth(1)).toHaveAttribute('aria-checked', 'true')
    await expect.element(screen.getByText('2 selected')).toBeVisible()
    // A tap in selection mode toggles the row instead of opening it.
    await boxes.nth(1).click()
    await expect.element(boxes.nth(1)).toHaveAttribute('aria-checked', 'false')
    await boxes.nth(1).click()
    await screen.getByRole('button', { name: 'Archive selected' }).click()
    await vi.waitFor(() => {
      expect(api.posted('archive')).toBeTruthy()
      expect(
        api.calls.some((call) => call.path === '/api/email/threads/thread-2/archive'),
      ).toBe(true)
    })
    await expect.element(screen.getByText('Archived 2 conversations')).toBeVisible()
    await expect.element(screen.getByRole('checkbox').first()).not.toBeInTheDocument()
  })

  test('groups starred emails above the remaining emails', async () => {
    stubApi({ secondThread: true, secondStarred: true })
    const screen = await shell.renderInbox()
    const starred = screen.getByRole('list', { name: 'Starred' })
    const emails = screen.getByRole('list', { name: 'Emails' })
    await expect.element(starred.getByText('Board meeting notes')).toBeVisible()
    await expect.element(emails.getByText('Lease renewal 2027')).toBeVisible()
    for (const name of ['Starred', 'Emails']) {
      const heading = screen.getByRole('heading', { name, exact: true })
      await expect.element(heading).toBeVisible()
      expect(heading.element().classList.contains('text-muted-foreground')).toBe(true)
    }
    expect(starred.element().getBoundingClientRect().bottom).toBeLessThan(
      emails.element().getBoundingClientRect().top,
    )
    if (shell.name === 'desktop') {
      await userEvent.keyboard('j')
      await expect
        .element(starred.getByRole('button', { name: /Board meeting notes/ }))
        .toHaveAttribute('aria-current', 'true')
    }
  })

  test('switching accounts shows one inbox, for the chosen account', async () => {
    stubApi()
    const screen = await shell.renderInbox()
    await expect.element(screen.getByText('Lease renewal 2027')).toBeVisible()
    await shell.switchAccount(screen, 'Home')
    await expect.element(screen.getByText('Climbing on Saturday')).toBeVisible()
    await expect.element(screen.getByRole('menu')).not.toBeInTheDocument()
    if (shell.name === 'desktop')
      expect(
        screen.getByRole('button', { name: 'All email accounts' }).all(),
      ).toHaveLength(1)
    else
      expect(
        screen.getByRole('button', { name: 'Email account: Home' }).all(),
      ).toHaveLength(1)
    await expect.element(screen.getByText('Lease renewal 2027')).not.toBeInTheDocument()
  })

  test('hides the attachments button for a conversation without files', async () => {
    stubApi()
    const screen = await shell.openThread()
    await expect
      .element(screen.getByText('Please sign the attached lease by April 1.'))
      .toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: 'Attachments', exact: true }))
      .not.toBeInTheDocument()
  })

  test('lists attachments across the thread and shares the exact selected file', async () => {
    const api = stubApi({ attachments: true })
    const share = vi.fn(async (_data: ShareData) => undefined)
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: () => true,
    })
    try {
      const screen = await shell.openThread()
      await expect
        .element(screen.getByRole('button', { name: 'Share email link' }))
        .not.toBeInTheDocument()
      await screen.getByRole('button', { name: 'Attachments', exact: true }).click()
      const dialog = screen.getByRole('dialog', { name: 'Attachments' })
      await expect
        .element(dialog.getByText('2 attachments in this conversation'))
        .toBeVisible()
      await expect.element(dialog.getByText('lease.pdf')).toBeVisible()
      await expect.element(dialog.getByText('receipt.txt')).toBeVisible()
      const receiptShare = dialog.getByRole('button', { name: 'Share receipt.txt' })
      await expect.element(receiptShare).toBeEnabled()
      await receiptShare.click()
      const receipt = share.mock.calls[0]?.[0].files?.[0]
      expect(receipt?.name).toBe('receipt.txt')
      expect(await receipt?.text()).toBe('receipt bytes')
      const leaseShare = dialog.getByRole('button', { name: 'Share lease.pdf' })
      await expect.element(leaseShare).toBeEnabled()
      await leaseShare.click()
      const lease = share.mock.calls[1]?.[0].files?.[0]
      expect(lease?.type).toBe('application/pdf')
      expect(await lease?.text()).toBe('lease bytes')
      expect(
        api.calls.some((call) => call.path.endsWith('/message-2/attachments/0')),
      ).toBe(true)
      // The desktop also saves a file; a phone saves through the share sheet.
      const leaseDownload = dialog.getByRole('button', { name: 'Download lease.pdf' })
      if (shell.name === 'desktop') {
        await expect.element(leaseDownload).toBeEnabled()
        const saved: string[] = []
        const onClick = (event: MouseEvent) => {
          const anchor = event.target
          if (anchor instanceof HTMLAnchorElement && anchor.download) {
            saved.push(anchor.download)
            event.preventDefault()
          }
        }
        document.addEventListener('click', onClick, true)
        try {
          await leaseDownload.click()
        } finally {
          document.removeEventListener('click', onClick, true)
        }
        expect(saved).toEqual(['lease.pdf'])
        expect(share).toHaveBeenCalledTimes(2)
      } else {
        await expect.element(leaseDownload).not.toBeInTheDocument()
      }
      await userEvent.keyboard('{Escape}')
      await expect.element(dialog).not.toBeInTheDocument()
      await expect
        .element(screen.getByRole('region', { name: 'Email thread' }))
        .toBeVisible()
    } finally {
      Reflect.deleteProperty(navigator, 'share')
      Reflect.deleteProperty(navigator, 'canShare')
    }
  })

  test('keeps an unsent reply after leaving and reopening the thread', async () => {
    stubApi()
    const first = await shell.openThread()
    const body = first.getByRole('textbox', { name: 'Reply message' })
    await body.fill('Draft while offline')
    await first.unmount()
    const reopened = await shell.openThread()
    await expect
      .element(reopened.getByRole('textbox', { name: 'Reply message' }))
      .toHaveValue('Draft while offline')
  })

  test('requires review when a saved reply target changes and keeps Enter for newlines', async () => {
    const options = { newReplyTarget: false }
    const api = stubApi(options)
    const first = await shell.openThread()
    await first.getByRole('textbox', { name: 'Reply message' }).fill('Draft reply')
    await userEvent.keyboard('{End}{Enter}Second line')
    await expect
      .element(first.getByRole('textbox', { name: 'Reply message' }))
      .toHaveValue('Draft reply\nSecond line')
    expect(api.posted('reply')).toBeUndefined()
    await first.unmount()

    options.newReplyTarget = true
    const reopened = await shell.openThread()
    const send = reopened.getByRole('button', { name: 'Send reply' })
    await expect.element(send).toBeDisabled()
    await expect.element(reopened.getByText(/^To New sender/)).toBeVisible()
    await reopened.getByRole('button', { name: 'Use current recipients' }).click()
    await send.click()
    await vi.waitFor(() =>
      expect(api.posted('reply')?.body).toMatchObject({
        body: 'Draft reply\nSecond line',
        replyAll: true,
        reviewedTarget: {
          messageId: 'message-new',
          to: 'New sender <new@example.com>',
          cc: '',
        },
      }),
    )
  })

  test('opens a search result with the keyboard and returns focus to the search field', async () => {
    stubApi()
    const screen = await shell.renderInbox()
    await shell.openSearch(screen)
    const input = shell.searchbox(screen)
    await userEvent.type(input, 'lease')
    const ask = screen.getByRole('button', { name: /Ask the agent/ })
    const result = screen
      .getByRole('list', { name: 'Search results' })
      .getByRole('button', { name: /Lease renewal 2027/ })
    await expect.element(result).toBeVisible()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(ask).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(result).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(ask).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect.element(input).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    await expect
      .element(screen.getByRole('region', { name: 'Email thread' }))
      .toBeVisible()
  })

  test('keeps unread indicators spaced apart and dates visible on hover', async () => {
    stubApi({ unread: true })
    const screen = await shell.renderInbox()
    const row = screen.getByRole('list', { name: 'Emails' }).getByRole('listitem')
    const dot = row.getByLabelText('Unread')
    const avatar = row.getByText('LA', { exact: true })
    const date = row.getByText(formatEmailDate({ date: summary.date }).label, {
      exact: true,
    })

    await expect.element(dot).toBeVisible()
    await expect
      .element(screen.getByRole('heading', { name: 'Starred', exact: true }))
      .not.toBeInTheDocument()
    await expect
      .element(screen.getByRole('heading', { name: 'Emails', exact: true }))
      .not.toBeInTheDocument()
    expect(
      avatar.element().getBoundingClientRect().left -
        dot.element().getBoundingClientRect().right,
    ).toBeGreaterThanOrEqual(4)
    await userEvent.hover(row.getByText(summary.subject))
    await expect.poll(() => getComputedStyle(date.element()).opacity).toBe('1')
    if (shell.name === 'desktop') {
      const action = row.getByRole('button', { name: 'Archive thread' })
      const toolbar = action.element().parentElement!
      await expect.poll(() => getComputedStyle(toolbar).opacity).toBe('1')
      expect(toolbar.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        date.element().getBoundingClientRect().bottom,
      )
    }
  })

  test('offers every folder and lists it from Gmail', async () => {
    const api = stubApi()
    const screen = await shell.renderInbox()
    await expect.element(screen.getByText('Lease renewal 2027')).toBeVisible()
    await shell.openFolders(screen)
    for (const name of ['Inbox', 'Unread', 'Drafts', 'Sent', 'All'])
      await expect.element(shell.folder(screen, name)).toBeVisible()
    await expect.element(shell.folder(screen, 'Starred')).not.toBeInTheDocument()
    await shell.folder(screen, 'Drafts').click()
    await vi.waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.path === '/api/email/threads' && call.search.get('folder') === 'drafts',
        ),
      ).toBe(true),
    )
  })

  test('a draft in Drafts opens in the composer and Save draft updates it in Gmail', async () => {
    const api = stubApi()
    const screen = await shell.renderInbox()
    await shell.openFolders(screen)
    await shell.folder(screen, 'Drafts').click()
    await screen.getByText('Quarterly plan').click()
    const composer = screen.getByRole('dialog', { name: 'Draft' })
    await expect
      .element(composer.getByRole('combobox', { name: 'To' }))
      .toHaveValue('pat@example.com')
    await expect
      .element(composer.getByRole('textbox', { name: 'Message body' }))
      .toHaveValue('First pass.')
    await composer.getByRole('textbox', { name: 'Message body' }).fill('Second pass.')
    await composer.getByRole('button', { name: 'Save draft' }).click()
    await expect.element(composer).not.toBeInTheDocument()
    const saved = api.calls.find(
      (call) => call.method === 'POST' && call.path === '/api/email/drafts',
    )
    expect(saved?.body).toMatchObject({
      accountId: 'work',
      draftId: 'draft-1',
      to: 'pat@example.com',
      subject: 'Quarterly plan',
      body: 'Second pass.',
    })
  })

  test('Save draft in New email stores it in Gmail and empties the composer', async () => {
    const api = stubApi()
    const screen = await shell.renderInbox()
    await screen.getByRole('button', { name: 'Compose email' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    await composer.getByRole('combobox', { name: 'To' }).fill('zed@nowhere.test')
    await composer.getByRole('textbox', { name: 'Subject' }).fill('Launch')
    await composer.getByRole('textbox', { name: 'Message body' }).fill('Ship it.')
    await composer.getByRole('button', { name: 'Save draft' }).click()
    await expect.element(composer).not.toBeInTheDocument()
    expect(
      api.calls.find(
        (call) => call.method === 'POST' && call.path === '/api/email/drafts',
      )?.body,
    ).toEqual({
      accountId: 'work',
      to: 'zed@nowhere.test',
      subject: 'Launch',
      body: 'Ship it.',
    })
    await screen.getByRole('button', { name: 'Compose email' }).click()
    await expect
      .element(
        screen
          .getByRole('dialog', { name: 'New email' })
          .getByRole('textbox', { name: 'Message body' }),
      )
      .toHaveValue('')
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

  test('a new email on a phone fills the screen, with Send in its top bar', async () => {
    if (shell.name !== 'phone') return
    stubApi()
    const screen = await shell.renderInbox()
    await screen.getByRole('button', { name: 'Compose email' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    await expect.element(composer).toBeVisible()
    await expect
      .poll(() => {
        const box = composer.element().getBoundingClientRect()
        return [box.width, box.height]
      })
      .toEqual([innerWidth, innerHeight])
    const body = screen.getByRole('textbox', { name: 'Message body' })
    const send = screen.getByRole('button', { name: 'Send' }).element()
    // Send stays at the top, where the keyboard never covers it.
    expect(send.getBoundingClientRect().bottom).toBeLessThan(
      body.element().getBoundingClientRect().top,
    )
    expect(send.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    // A long message gets the rest of the screen to scroll in.
    expect(body.element().getBoundingClientRect().height).toBeGreaterThan(innerHeight / 2)
    await expect
      .element(screen.getByRole('button', { name: 'Attach files' }))
      .toBeVisible()
  })

  test('Send now ends the countdown and confirms delivery', async () => {
    const api = stubApi({ outbox: true })
    if (shell.name === 'phone') await page.viewport(390, 844)
    const screen = await render(tree(shell.name, <EmailOutbox />))
    await screen.getByRole('button', { name: 'Send now' }).click()
    await expect.element(screen.getByText('Email sent')).toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: 'Undo' }))
      .not.toBeInTheDocument()
    expect(api.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      action: 'send',
    })
  })

  test('Undo restores the message, copy recipients and attachments', async () => {
    const api = stubApi({ outbox: true })
    if (shell.name === 'phone') await page.viewport(390, 844)
    const screen = await render(tree(shell.name, <EmailOutbox />))
    await expect.element(screen.getByRole('button', { name: 'Send now' })).toBeVisible()
    await screen.getByRole('button', { name: 'Undo' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    await expect
      .element(composer.getByRole('combobox', { name: 'To' }))
      .toHaveValue('zed@example.com')
    await expect
      .element(composer.getByRole('textbox', { name: 'Cc' }))
      .toHaveValue('cc@example.com')
    await expect
      .element(composer.getByRole('textbox', { name: 'Bcc' }))
      .toHaveValue('bcc@example.com')
    await expect
      .element(composer.getByRole('textbox', { name: 'Subject' }))
      .toHaveValue('Launch')
    await expect
      .element(composer.getByRole('textbox', { name: 'Message body' }))
      .toHaveValue('Ship it.')
    await expect.element(composer.getByText('hello.txt')).toBeVisible()
    expect(api.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      action: 'undo',
    })
  })

  test('Save draft keeps an undone email as a Gmail draft, with no notice', async () => {
    const api = stubApi({ outbox: true })
    if (shell.name === 'phone') await page.viewport(390, 844)
    const screen = await render(tree(shell.name, <EmailOutbox />))
    await screen.getByRole('button', { name: 'Undo' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    await expect.element(composer.getByText('hello.txt')).toBeVisible()
    await composer.getByRole('button', { name: 'Save draft' }).click()
    await expect.element(composer).not.toBeInTheDocument()
    expect(
      api.calls.find(
        (call) => call.method === 'POST' && call.path === '/api/email/drafts',
      )?.body,
    ).toEqual({
      accountId: 'work',
      to: 'zed@example.com',
      cc: 'cc@example.com',
      bcc: 'bcc@example.com',
      subject: 'Launch',
      body: 'Ship it.',
      attachments: [
        { filename: 'hello.txt', mimeType: 'text/plain', dataBase64: 'SGk=' },
      ],
    })
    await expect.poll(() => discarded(api.calls)).toBe(true)
    await expect.element(screen.getByText('Sending canceled')).not.toBeInTheDocument()
    await expect
      .element(screen.getByRole('button', { name: 'Open draft' }))
      .not.toBeInTheDocument()
  })

  test('closing an undone email keeps it as the New email draft, with no notice', async () => {
    const api = stubApi({ outbox: true })
    if (shell.name === 'phone') await page.viewport(390, 844)
    const screen = await render(tree(shell.name, <EmailOutbox />))
    await screen.getByRole('button', { name: 'Undo' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    await expect
      .element(composer.getByRole('textbox', { name: 'Message body' }))
      .toHaveValue('Ship it.')
    await composer.getByRole('button', { name: 'Close' }).click()
    await expect.element(composer).not.toBeInTheDocument()
    await expect.poll(() => discarded(api.calls)).toBe(true)
    await expect.element(screen.getByText('Sending canceled')).not.toBeInTheDocument()
    const key = projectStorageKey({ key: 'email-compose:work' })
    expect(localStorage.getItem(key + ':subject')).toBe('Launch')
    expect(localStorage.getItem(key + ':to')).toBe('zed@example.com')
    expect(localStorage.getItem(key + ':body')).toBe('Ship it.')
  })

  test('Cc and Bcc open from small toggles in To and are sent with the email', async () => {
    const api = stubApi()
    const screen = await shell.renderInbox()
    await screen.getByRole('button', { name: 'Compose email' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    // Until used, Cc and Bcc are only toggles: no extra rows.
    await expect
      .element(composer.getByRole('textbox', { name: 'Cc' }))
      .not.toBeInTheDocument()
    await composer.getByRole('combobox', { name: 'To' }).fill('zed@nowhere.test')
    await composer.getByRole('button', { name: 'Add Cc' }).click()
    const cc = composer.getByRole('textbox', { name: 'Cc' })
    await expect.element(cc).toHaveFocus()
    await expect
      .element(composer.getByRole('button', { name: 'Add Cc' }))
      .not.toBeInTheDocument()
    await userEvent.keyboard('riley@nowhere.test{Enter}')
    // Bcc is still closed, so Return goes on to Subject.
    await expect.element(composer.getByRole('textbox', { name: 'Subject' })).toHaveFocus()
    await composer.getByRole('button', { name: 'Add Bcc' }).click()
    await expect.element(composer.getByRole('textbox', { name: 'Bcc' })).toHaveFocus()
    await userEvent.keyboard('jordan@nowhere.test')
    await composer.getByRole('textbox', { name: 'Subject' }).fill('Launch')
    await composer.getByRole('textbox', { name: 'Message body' }).fill('Ship it.')
    const animate = vi.spyOn(HTMLLIElement.prototype, 'animate')
    try {
      await composer.getByRole('button', { name: 'Send' }).click()
      await vi.waitFor(() => expect(animate).toHaveBeenCalledTimes(1))
      expect(animate.mock.contexts[0]).toBe(
        screen.getByText('Launch').element().closest('li'),
      )
    } finally {
      animate.mockRestore()
    }
    await vi.waitFor(() =>
      expect(
        api.calls.find((call) => call.path === '/api/email/send')?.body,
      ).toMatchObject({
        to: 'zed@nowhere.test',
        cc: 'riley@nowhere.test',
        bcc: 'jordan@nowhere.test',
      }),
    )
  })

  test('Tab preserves the typed recipient and invalid fields prevent sending', async () => {
    stubApi()
    const screen = await shell.renderInbox()
    await screen.getByRole('button', { name: 'Compose email' }).click()
    const dialog = screen.getByRole('dialog', { name: 'New email' })
    const to = dialog.getByRole('combobox', { name: 'To' })
    const send = dialog.getByRole('button', { name: 'Send' })
    await to.fill('landlord')
    await expect
      .element(dialog.getByRole('option', { name: /landlord@example.com/ }))
      .toBeVisible()
    await userEvent.keyboard('{ArrowDown}{Tab}')
    await expect.element(to).toHaveValue('landlord')
    await expect.element(to).toHaveAttribute('aria-invalid', 'true')
    await expect.element(dialog.getByText('Enter a subject.')).not.toBeInTheDocument()
    await to.fill('landlord@example.com')
    await dialog.getByRole('textbox', { name: 'Message body' }).fill('Message')
    await expect.element(send).toBeDisabled()
    await dialog.getByRole('textbox', { name: 'Subject' }).fill('Lease')
    await dialog.getByRole('button', { name: 'Add Bcc' }).click()
    const bcc = dialog.getByRole('textbox', { name: 'Bcc' })
    await bcc.fill('bad address')
    await expect.element(bcc).toHaveAttribute('aria-invalid', 'true')
    await expect.element(send).toBeDisabled()
    await bcc.fill('copy@example.com')
    await expect.element(send).toBeEnabled()
  })

  test('Return in To and Subject moves to the next field instead of sending', async () => {
    const api = stubApi()
    const screen = await shell.renderInbox()
    await screen.getByRole('button', { name: 'Compose email' }).click()
    const to = screen.getByRole('combobox', { name: 'To' })
    // An address nobody in the inbox has, so no suggestion takes the Return.
    await to.fill('zed@nowhere.test')
    await userEvent.keyboard('{Enter}')
    await expect.element(screen.getByRole('textbox', { name: 'Subject' })).toHaveFocus()
    await userEvent.keyboard('Lease{Enter}')
    await expect
      .element(screen.getByRole('textbox', { name: 'Message body' }))
      .toHaveFocus()
    expect(api.calls.some((call) => call.path === '/api/email/send')).toBe(false)
  })

  test('a new email docks to the bottom right on desktop and leaves the page usable', async () => {
    if (shell.name !== 'desktop') return
    localStorage.removeItem('agent-center:email-composer-frame')
    const api = stubApi()
    const screen = await shell.renderInbox()
    await screen.getByRole('button', { name: 'Compose email' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    await expect.element(composer).toBeVisible()
    await expect
      .poll(() => {
        const box = composer.element().getBoundingClientRect()
        return [
          Math.round(window.innerWidth - box.right),
          Math.round(window.innerHeight - box.bottom),
        ]
      })
      .toEqual([16, 16])
    const row = screen.getByRole('list', { name: 'Emails' }).getByRole('listitem')
    await userEvent.hover(row.getByText(summary.subject))
    await row.getByRole('button', { name: 'Star thread' }).click()
    await vi.waitFor(() =>
      expect(api.posted('labels')?.body).toMatchObject({ starred: true }),
    )
    await expect.element(composer).toBeVisible()
  })

  test('the desktop composer moves by its header and resizes from its corner', async () => {
    if (shell.name !== 'desktop') return
    localStorage.removeItem('agent-center:email-composer-frame')
    stubApi()
    const screen = await shell.renderInbox()
    await screen.getByRole('button', { name: 'Compose email' }).click()
    const composer = screen.getByRole('dialog', { name: 'New email' })
    await expect.element(composer).toBeVisible()
    const box = () => composer.element().getBoundingClientRect()
    await expect.poll(() => Math.round(innerWidth - box().right)).toBe(16)
    const before = box()

    // Drag the header up and to the left.
    const title = screen.getByRole('heading', { name: 'New email' }).element()
    const from = title.getBoundingClientRect()
    await userEvent.pointer([
      { keys: '[MouseLeft>]', coords: { x: from.left + 5, y: from.top + 5 } },
      { coords: { x: from.left - 95, y: from.top - 45 } },
      { keys: '[/MouseLeft]' },
    ])
    await expect.poll(() => Math.round(before.left - box().left)).toBe(100)
    expect(Math.round(before.top - box().top)).toBe(50)
    expect(Math.round(box().width)).toBe(Math.round(before.width))

    // Drag the top-left corner out: wider and taller, bottom-right corner fixed.
    const moved = box()
    await userEvent.pointer([
      { keys: '[MouseLeft>]', coords: { x: moved.left + 4, y: moved.top + 4 } },
      { coords: { x: moved.left - 56, y: moved.top - 36 } },
      { keys: '[/MouseLeft]' },
    ])
    await expect.poll(() => Math.round(box().width - moved.width)).toBe(60)
    expect(Math.round(box().height - moved.height)).toBe(40)
    expect(Math.round(box().right)).toBe(Math.round(moved.right))
    // The message grows into the new height.
    const body = screen.getByRole('textbox', { name: 'Message body' }).element()
    expect(body.getBoundingClientRect().bottom).toBeGreaterThan(moved.bottom - 120)

    // The corner resizes from the keyboard too.
    const resize = screen.getByRole('separator', { name: 'Resize composer' })
    const wide = box().width
    resize.element().focus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.poll(() => Math.round(box().width - wide)).toBe(16)

    // Double-clicking the header docks it back in the corner at its first size.
    await userEvent.dblClick(screen.getByRole('heading', { name: 'New email' }))
    await expect.poll(() => Math.round(innerWidth - box().right)).toBe(16)
    expect(Math.round(innerHeight - box().bottom)).toBe(16)
    expect(Math.round(box().width)).toBe(Math.round(before.width))
    localStorage.removeItem('agent-center:email-composer-frame')
  })

  test('archiving from a desktop row slides it out before it leaves the list', async () => {
    if (shell.name !== 'desktop') return
    const api = stubApi()
    const screen = await shell.renderInbox()
    const row = screen.getByRole('list', { name: 'Emails' }).getByRole('listitem')
    await userEvent.hover(row.getByText(summary.subject))
    await row.getByRole('button', { name: 'Archive thread' }).click()
    const exit = row.element().querySelector('[data-leaving]')
    expect(exit).not.toBeNull()
    expect(api.posted('archive')).toBeFalsy()
    await vi.waitFor(() => expect(api.posted('archive')).toBeTruthy())
    // The stubbed list still returns the thread, so its row must be visible again.
    await expect.poll(() => document.querySelector('[data-leaving]')).toBeNull()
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

  test('archiving an open thread opens the next on desktop and returns to the list on a phone', async () => {
    stubApi({ secondThread: true })
    const screen = await shell.openThread()
    await expect
      .element(screen.getByText('Please sign the attached lease by April 1.'))
      .toBeVisible()
    await shell.threadAction(screen, 'Archive')
    if (shell.name === 'desktop')
      await expect
        .element(screen.getByRole('region', { name: 'Email thread' }))
        .toBeInTheDocument()
    else {
      await expect
        .element(screen.getByRole('region', { name: 'Email thread' }))
        .not.toBeInTheDocument()
      await expect.element(screen.getByText('Board meeting notes')).toBeVisible()
    }
  })

  test('deleting a thread offers Undo, which takes it out of Trash', async () => {
    const api = stubApi()
    const screen = await shell.openThread()
    await expect
      .element(screen.getByText('Please sign the attached lease by April 1.'))
      .toBeVisible()
    const animate = vi.spyOn(HTMLLIElement.prototype, 'animate')
    try {
      await shell.threadAction(screen, 'Delete')
      await vi.waitFor(() => expect(animate).toHaveBeenCalledTimes(1))
      expect(animate.mock.calls[0]?.[0]).toMatchObject([
        { opacity: 1 },
        { opacity: 0, height: '0px' },
      ])
    } finally {
      animate.mockRestore()
    }
    await expect.element(screen.getByText('All caught up')).toBeVisible()
    await vi.waitFor(() => expect(api.posted('trash')).toBeTruthy())
    await shell.afterLeavingThread(screen)
    await screen.getByRole('button', { name: 'Undo' }).click()
    await vi.waitFor(() => expect(api.posted('untrash')).toBeTruthy())
    await expect.element(screen.getByText('Lease renewal 2027')).toBeVisible()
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

test('a phone mail notification URL opens its named thread directly', async () => {
  stubApi()
  await page.viewport(390, 844)
  window.location.hash = '#/email/work?thread=thread-1'
  const screen = await render(
    tree(
      'notification',
      <PhoneGlobalShell page='email'>
        <EmailPage
          accountId='work'
          threadId='thread-1'
          onNavigate={(to) => {
            window.location.hash = to
          }}
        />
      </PhoneGlobalShell>,
    ),
  )
  await expect.element(screen.getByRole('region', { name: 'Email thread' })).toBeVisible()
  await expect
    .element(screen.getByText('Please sign the attached lease by April 1.'))
    .toBeVisible()
  await screen.getByRole('button', { name: 'Back to inbox' }).click()
  await expect.poll(() => window.location.hash).toBe('#/email/work')
})

test('an open phone thread floats its toolbar and reply field over the messages', async () => {
  stubApi()
  await page.viewport(390, 844)
  window.location.hash = '#/email/work?thread=thread-1'
  const screen = await render(
    tree(
      'floating-thread',
      <PhoneGlobalShell page='email' hideBars>
        <EmailPage
          accountId='work'
          threadId='thread-1'
          onNavigate={(to) => {
            window.location.hash = to
          }}
        />
      </PhoneGlobalShell>,
    ),
  )
  await expect
    .element(screen.getByText('Please sign the attached lease by April 1.'))
    .toBeVisible()
  // The page header and its notifications bell give the screen to the thread.
  expect(screen.getByRole('heading', { name: 'Email', exact: true }).query()).toBeNull()
  expect(screen.getByRole('navigation', { name: 'Main navigation' }).query()).toBeNull()

  const back = screen.getByRole('button', { name: 'Back to inbox' }).element()
  const toolbar = back.closest('.absolute') as HTMLElement
  const thread = screen.getByRole('region', { name: 'Email thread' }).element()
  const composer = [...thread.children].find(
    (child) => child !== toolbar && getComputedStyle(child).position === 'absolute',
  ) as HTMLElement
  expect(composer).toBeDefined()
  expect(getComputedStyle(toolbar).backdropFilter).toContain('blur')
  // Only the reply field floats at the bottom, without a bar behind it.
  expect(getComputedStyle(composer).backdropFilter).toBe('none')
  expect(getComputedStyle(composer).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  // The messages scroll under both bars, padded so nothing starts hidden.
  const stream = [...thread.querySelectorAll<HTMLElement>('div')].find(
    (element) => getComputedStyle(element).overflowY === 'auto',
  ) as HTMLElement
  await expect
    .poll(() => parseFloat(getComputedStyle(stream).paddingTop))
    .toBeGreaterThanOrEqual(toolbar.offsetHeight)
  await expect
    .poll(() => parseFloat(getComputedStyle(stream).paddingBottom))
    .toBeGreaterThanOrEqual(composer.offsetHeight)
  expect(stream.getBoundingClientRect().top).toBeLessThanOrEqual(
    toolbar.getBoundingClientRect().top + 1,
  )
})

test('a thread stays at its latest message while bodies grow, unless the reader scrolls up', async () => {
  stubApi()
  const message = (id: string) => ({
    id,
    threadId: 'thread-1',
    from: summary.from,
    to: summary.to,
    subject: summary.subject,
    date: summary.date,
    snippet: summary.snippet,
    body: `Body of ${id}`,
    labelIds: ['INBOX'],
    attachments: [],
  })
  const screen = await render(
    tree(
      'stream-follow',
      <div style={{ height: 300, display: 'flex', flexDirection: 'column' }}>
        <EmailMessageStream
          accountId='work'
          threadId='thread-1'
          messages={[message('m1'), message('m2'), message('m3')]}
          loading={false}
          error={null}
          onOpenAttachment={() => {}}
        />
      </div>,
    ),
  )
  await expect.element(screen.getByText('Body of m3')).toBeInTheDocument()
  const stream = screen.container.querySelector<HTMLElement>('.overflow-y-auto')!
  const content = stream.firstElementChild as HTMLElement
  // Safari, which phones run, has no scroll anchoring to hide the problem.
  stream.style.overflowAnchor = 'none'
  const atBottom = () => stream.scrollHeight - stream.scrollTop - stream.clientHeight < 2
  // A body that finishes loading later, taller than it first rendered.
  const grow = () => {
    const filler = document.createElement('div')
    filler.style.height = '600px'
    content.prepend(filler)
  }
  grow()
  await expect.poll(atBottom).toBe(true)

  stream.dispatchEvent(new WheelEvent('wheel', { deltaY: -1000, bubbles: true }))
  stream.scrollTop = 0
  await expect.poll(() => stream.scrollTop).toBe(0)
  await new Promise((resolve) => setTimeout(resolve, 50))
  grow()
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(stream.scrollTop).toBe(0)
})

afterEach(expectEveryRequestMocked)
