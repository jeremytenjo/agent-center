import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { PhoneEmail } from '../../src/modules/phoneAccess/ui/PhoneEmail/PhoneEmail'
import { PhoneEmailCompose } from '../../src/modules/phoneAccess/ui/PhoneEmailCompose/PhoneEmailCompose'

beforeEach(() => {
  sessionStorage.clear()
  window.location.hash = '#/email'
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubPhoneEmailApi() {
  let accountCalls = 0
  let threadCalls = 0
  const sentPayloads: {
    accountId: string
    to: string
    subject: string
    body: string
  }[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    if (path === '/api/email/send' && init?.method?.toUpperCase() === 'POST') {
      sentPayloads.push(JSON.parse(String(init.body ?? '{}')))
      return Response.json({ id: 'sent-1' })
    }
    if (path === '/api/email/contacts') {
      const query = (url.searchParams.get('q') ?? '').toLowerCase()
      return Response.json({
        contacts: 'jordan'.startsWith(query)
          ? [{ email: 'jordan@contacts.dev', name: 'Jordan Reyes' }]
          : [],
        status: 'ok',
      })
    }
    if (path === '/api/email/accounts') {
      accountCalls += 1
      return Response.json({
        accounts: [
          {
            id: 'personal-gmail',
            label: 'Personal',
            email: 'alex@gmail.com',
            mode: 'oauth',
            connectedAt: '2026-12-18T10:00:00.000Z',
          },
          {
            id: 'work-gmail',
            label: 'Work',
            email: 'alex@acme.dev',
            mode: 'oauth',
            connectedAt: '2026-12-18T11:00:00.000Z',
          },
        ],
        detectedClis: [],
      })
    }
    if (path === '/api/email/threads') {
      threadCalls += 1
      const accountId = url.searchParams.get('accountId')
      if (accountId === 'work-gmail') {
        return Response.json({
          threads: [
            {
              id: 'work-1',
              subject: 'Q4 launch checklist',
              snippet: 'Ready for launch.',
              from: 'Sam Lee <sam@acme.dev>',
              to: 'alex@acme.dev',
              date: 'Fri, 18 Dec 2026 14:30:00 +0000',
              messageCount: 1,
              unread: true,
              starred: false,
              labelIds: ['INBOX', 'UNREAD'],
            },
          ],
        })
      }
      return Response.json({
        threads: [
          {
            id: 'personal-1',
            subject: 'Weekend plans',
            snippet: 'Are we still on for Saturday?',
            from: 'Taylor <taylor@gmail.com>',
            to: 'alex@gmail.com',
            date: 'Fri, 18 Dec 2026 12:00:00 +0000',
            messageCount: 1,
            unread: false,
            starred: false,
            labelIds: ['INBOX'],
          },
        ],
      })
    }
    return Response.json({ error: `unexpected ${path}` }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return {
    getAccountCalls: () => accountCalls,
    getThreadCalls: () => threadCalls,
    getSentPayloads: () => sentPayloads,
  }
}

test('switches email accounts and refreshes from the top-right header menu', async () => {
  const api = stubPhoneEmailApi()
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <PhoneEmail />
    </SWRConfig>,
  )

  await expect.element(screen.getByText('Weekend plans')).toBeVisible()
  await expect.element(screen.getByText('alex@gmail.com')).toBeVisible()

  // Inline accounts section and standalone refresh button are gone.
  expect(screen.getByRole('heading', { name: 'Accounts' }).query()).toBeNull()
  expect(screen.getByRole('button', { name: 'Refresh inbox' }).query()).toBeNull()

  // Open the top-right menu and verify accounts + refresh options.
  const menuButton = screen.getByRole('button', { name: 'Email menu' })
  await menuButton.click()

  const personalOption = screen.getByRole('menuitemradio', { name: /Personal/ })
  const workOption = screen.getByRole('menuitemradio', { name: /Work/ })
  await expect.element(personalOption).toHaveAttribute('aria-checked', 'true')
  await expect.element(workOption).toHaveAttribute('aria-checked', 'false')
  await expect.element(screen.getByRole('menuitem', { name: 'Refresh' })).toBeVisible()

  // Select the second account and confirm conversations update.
  await workOption.click()
  await expect.element(screen.getByText('Q4 launch checklist')).toBeVisible()
  await expect.element(screen.getByText('alex@acme.dev')).toBeVisible()

  // Trigger Refresh from the menu and confirm both accounts and threads revalidate.
  const accountsBefore = api.getAccountCalls()
  const threadsBefore = api.getThreadCalls()
  await menuButton.click()
  await screen.getByRole('menuitem', { name: 'Refresh' }).click()

  await expect.poll(() => api.getAccountCalls()).toBeGreaterThan(accountsBefore)
  await expect.poll(() => api.getThreadCalls()).toBeGreaterThan(threadsBefore)
})

test('links the top-right compose button to the email compose page', async () => {
  stubPhoneEmailApi()
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <PhoneEmail />
    </SWRConfig>,
  )

  await expect.element(screen.getByText('Weekend plans')).toBeVisible()

  const composeLink = screen.getByRole('link', { name: 'Compose email' })
  await expect.element(composeLink).toBeVisible()
  await expect
    .element(composeLink)
    .toHaveAttribute('href', '#/email/compose/personal-gmail')

  await screen.getByRole('button', { name: 'Email menu' }).click()
  await screen.getByRole('menuitemradio', { name: /Work/ }).click()
  await expect.element(composeLink).toHaveAttribute('href', '#/email/compose/work-gmail')
})

test('renders the compose page and sends an email', async () => {
  const api = stubPhoneEmailApi()
  window.location.hash = '#/email/compose/personal-gmail'
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <PhoneEmailCompose accountId='personal-gmail' />
    </SWRConfig>,
  )

  await expect.element(screen.getByRole('heading', { name: 'New email' })).toBeVisible()
  await expect.element(screen.getByText('From alex@gmail.com')).toBeVisible()
  expect(screen.getByRole('dialog').query()).toBeNull()
  await expect
    .element(screen.getByRole('link', { name: 'Back' }))
    .toHaveAttribute('href', '#/email')

  await screen.getByLabelText('To').fill('sam@example.com')
  await screen.getByLabelText('Subject').fill('Hello from phone')
  await screen.getByLabelText('Message body').fill('Quick update from my phone.')

  await screen.getByRole('button', { name: 'Send' }).click()

  await expect.poll(() => api.getSentPayloads().length).toBe(1)
  expect(api.getSentPayloads()[0]).toEqual({
    accountId: 'personal-gmail',
    to: 'sam@example.com',
    subject: 'Hello from phone',
    body: 'Quick update from my phone.',
  })
  await expect.poll(() => window.location.hash).toBe('#/email')
})

test('suggests recipients from recent threads in the compose To field', async () => {
  const api = stubPhoneEmailApi()
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <PhoneEmailCompose accountId='personal-gmail' />
    </SWRConfig>,
  )

  await expect.element(screen.getByText('From alex@gmail.com')).toBeVisible()

  const toField = screen.getByLabelText('To')
  await toField.fill('tay')
  const suggestion = screen.getByRole('option', { name: /Taylor/ })
  await expect.element(suggestion).toBeVisible()
  // The account's own address is never suggested.
  await toField.fill('alex')
  expect(screen.getByRole('option').query()).toBeNull()

  await toField.fill('tay')
  await screen.getByRole('option', { name: /Taylor/ }).click()
  await expect.element(toField).toHaveValue('taylor@gmail.com, ')

  await screen.getByLabelText('Subject').fill('Saturday')
  await screen.getByLabelText('Message body').fill('Still on.')
  await screen.getByRole('button', { name: 'Send' }).click()

  await expect.poll(() => api.getSentPayloads().length).toBe(1)
  expect(api.getSentPayloads()[0]?.to).toBe('taylor@gmail.com')
})

test('suggests people from Google contacts that are not in recent threads', async () => {
  const api = stubPhoneEmailApi()
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <PhoneEmailCompose accountId='personal-gmail' />
    </SWRConfig>,
  )

  await expect.element(screen.getByText('From alex@gmail.com')).toBeVisible()

  const toField = screen.getByLabelText('To')
  await toField.fill('jor')
  await screen.getByRole('option', { name: /Jordan Reyes/ }).click()
  await expect.element(toField).toHaveValue('jordan@contacts.dev, ')

  await screen.getByLabelText('Subject').fill('Hi')
  await screen.getByLabelText('Message body').fill('Hello.')
  await screen.getByRole('button', { name: 'Send' }).click()
  await expect.poll(() => api.getSentPayloads()[0]?.to).toBe('jordan@contacts.dev')
})
