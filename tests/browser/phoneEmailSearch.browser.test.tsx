import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { PhoneEmail } from '../../src/modules/phoneAccess/ui/PhoneEmail/PhoneEmail'
import {
  matchLoadedThreads,
  searchTerms,
} from '../../src/modules/email/ui/utils/emailSearchState/emailSearchState'

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const thread = (props: {
  id: string
  subject: string
  from: string
  snippet?: string
  unread?: boolean
}) => ({
  id: props.id,
  subject: props.subject,
  snippet: props.snippet ?? '',
  from: props.from,
  to: 'alex@gmail.com',
  date: 'Fri, 18 Dec 2026 12:00:00 +0000',
  messageCount: 1,
  unread: props.unread ?? false,
  starred: false,
  labelIds: ['INBOX'],
})

const inbox = [
  thread({
    id: 'inbox-1',
    subject: 'Deposit instructions for Manor Rd',
    from: 'Hayle Tenjo <hayle@gmail.com>',
    snippet: 'Forwarded message',
  }),
  thread({ id: 'inbox-2', subject: 'Weekend plans', from: 'Taylor <taylor@gmail.com>' }),
]

function stubSearchApi() {
  const searches: { q: string; folder: string; pageToken: string | null }[] = []
  let releaseSearch: (() => void) | null = null
  let holdSearches = false
  const agentRequests: { accountId: string; request: string }[] = []
  let releaseAgent: (() => void) | null = null
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/email/agent-search') {
      agentRequests.push(JSON.parse(String(init?.body ?? '{}')))
      await new Promise<void>((resolve) => (releaseAgent = resolve))
      return Response.json({
        summary: 'Your deposit instructions came from Hayle on Dec 18.',
        queries: ['from:hayle deposit', 'deposit instructions'],
        threads: [{ ...inbox[0], reason: 'Hayle forwarded the deposit instructions.' }],
      })
    }
    if (url.pathname === '/api/email/accounts')
      return Response.json({
        accounts: [
          {
            id: 'personal-gmail',
            label: 'Personal',
            email: 'alex@gmail.com',
            mode: 'oauth',
            connectedAt: '2026-12-18T10:00:00.000Z',
          },
        ],
        detectedClis: [],
      })
    if (url.pathname === '/api/email/contacts')
      return Response.json({
        contacts: [{ email: 'hayden@contacts.dev', name: 'Hayden Park' }],
        status: 'ok',
      })
    if (url.pathname === '/api/email/threads') {
      const q = url.searchParams.get('q')
      if (!q) return Response.json({ threads: inbox })
      const pageToken = url.searchParams.get('pageToken')
      searches.push({ q, folder: url.searchParams.get('folder') ?? '', pageToken })
      if (holdSearches) await new Promise<void>((resolve) => (releaseSearch = resolve))
      if (pageToken)
        return Response.json({
          threads: [
            thread({
              id: 'old-1',
              subject: 'Older deposit receipt',
              from: 'Bank <b@bank.ca>',
            }),
          ],
        })
      return Response.json({
        threads: [
          inbox[0],
          thread({
            id: 'archived-1',
            subject: 'Deposit confirmed',
            from: 'TD Canada Trust <alerts@td.com>',
            snippet: 'Your deposit was received.',
          }),
        ],
        nextPageToken: 'page-2',
      })
    }
    return Response.json({ error: `unexpected ${url.pathname}` }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return {
    searches,
    agentRequests,
    releaseAgent: () => releaseAgent?.(),
    hold: () => {
      holdSearches = true
    },
    release: () => {
      holdSearches = false
      releaseSearch?.()
    },
  }
}

const emailTree = (key: string) => (
  <SWRConfig key={key} value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <PhoneEmail />
  </SWRConfig>
)

const renderEmail = () => render(emailTree('first'))

test('extracts plain search terms and matches loaded threads locally', () => {
  expect(searchTerms({ query: 'deposit from:td "manor rd" -spam' }).terms).toEqual([
    'deposit',
    'manor rd',
  ])
  expect(
    matchLoadedThreads({
      threads: inbox,
      query: 'from:hayle deposit',
      filters: [],
    }).threads.map((item) => item.id),
  ).toEqual(['inbox-1'])
  expect(
    matchLoadedThreads({ threads: inbox, query: 'deposit has:attachment', filters: [] })
      .threads,
  ).toEqual([])
})

test('searches all mail from the header, shows instant inbox hits, then Gmail results', async () => {
  const api = stubSearchApi()
  const screen = await renderEmail()
  await expect.element(screen.getByText('Weekend plans')).toBeVisible()

  api.hold()
  await screen.getByRole('button', { name: 'Search email' }).click()
  const input = screen.getByRole('searchbox', { name: 'Search alex@gmail.com' })
  await expect.element(input).toHaveFocus()
  await userEvent.type(input, 'deposit')

  await expect.element(screen.getByText('In your inbox · searching more…')).toBeVisible()
  await expect
    .element(
      screen
        .getByRole('list', { name: 'Search results' })
        .getByText('Manor Rd', { exact: false }),
    )
    .toBeVisible()
  api.release()

  await expect.element(screen.getByText('Deposit confirmed')).toBeVisible()
  await expect.element(screen.getByText('2+ results')).toBeVisible()
  // Typing is debounced; under load an early keystroke may search first.
  await vi.waitFor(() =>
    expect(api.searches.at(-1)).toMatchObject({ q: 'deposit', folder: 'all' }),
  )
  await expect
    .element(screen.getByText('Deposit confirmed').element().querySelector('mark')!)
    .toHaveTextContent('Deposit')

  await screen.getByRole('button', { name: 'Load more' }).click()
  await expect.element(screen.getByText('Older deposit receipt')).toBeVisible()
  expect(api.searches.at(-1)).toMatchObject({ pageToken: 'page-2' })

  await screen.getByRole('button', { name: 'Unread' }).click()
  await screen.getByRole('radio', { name: 'Inbox' }).click()
  await vi.waitFor(() =>
    expect(api.searches.at(-1)).toMatchObject({
      q: 'deposit is:unread',
      folder: 'inbox',
    }),
  )
})

test('suggests people, remembers searches, and restores an open search after a thread', async () => {
  const api = stubSearchApi()
  const first = await renderEmail()
  await expect.element(first.getByText('Weekend plans')).toBeVisible()
  await first.getByRole('button', { name: 'Search email' }).click()
  await userEvent.type(first.getByRole('searchbox'), 'hay')

  const people = first.getByRole('region', { name: 'People' })
  await expect.element(people.getByText('hayle@gmail.com')).toBeVisible()
  await expect.element(people.getByText('hayden@contacts.dev')).toBeVisible()
  await people.getByText('hayle@gmail.com').click()

  await expect.element(first.getByRole('searchbox')).toHaveValue('from:hayle@gmail.com')
  await vi.waitFor(() => expect(api.searches.at(-1)?.q).toBe('from:hayle@gmail.com'))
  // Remount, as returning from a thread does.
  await first.rerender(emailTree('second'))
  const second = first
  await expect.element(second.getByRole('searchbox')).toHaveValue('from:hayle@gmail.com')
  await second.getByRole('button', { name: 'Clear search' }).click()
  await expect
    .element(
      second
        .getByRole('region', { name: 'Recent searches' })
        .getByText('from:hayle@gmail.com'),
    )
    .toBeVisible()

  await second.getByRole('button', { name: 'Cancel' }).click()
  await expect
    .element(second.getByRole('dialog', { name: 'Search email' }))
    .not.toBeInTheDocument()
  expect(sessionStorage.getItem('phone-email-search')).toBeNull()
})

test('asks the agent in natural language and shows its picks with reasons', async () => {
  const api = stubSearchApi()
  const first = await renderEmail()
  await expect.element(first.getByText('Weekend plans')).toBeVisible()
  await first.getByRole('button', { name: 'Search email' }).click()
  await userEvent.type(
    first.getByRole('searchbox'),
    'where are the deposit instructions for the house?',
  )

  await first.getByRole('button', { name: /Ask the agent/ }).click()
  await expect.element(first.getByText('Looking through your mail…')).toBeVisible()
  expect(api.agentRequests).toEqual([
    {
      accountId: 'personal-gmail',
      request: 'where are the deposit instructions for the house?',
    },
  ])
  api.releaseAgent()

  const answer = first.getByRole('region', { name: 'Agent answer' })
  await expect
    .element(answer.getByText('Your deposit instructions came from Hayle on Dec 18.'))
    .toBeVisible()
  await expect
    .element(answer.getByText('Hayle forwarded the deposit instructions.'))
    .toBeVisible()
  await expect
    .element(answer.getByRole('link', { name: /Deposit instructions for Manor Rd/ }))
    .toHaveAttribute('href', '#/email/personal-gmail/inbox-1')
  // Remount, as returning from a thread does.
  await first.rerender(emailTree('second'))
  const second = first
  const restored = second.getByRole('region', { name: 'Agent answer' })
  await expect
    .element(restored.getByText('Hayle forwarded the deposit instructions.'))
    .toBeVisible()
  await restored.getByRole('button', { name: 'Search for from:hayle deposit' }).click()
  await expect.element(second.getByRole('searchbox')).toHaveValue('from:hayle deposit')
  await vi.waitFor(() => expect(api.searches.at(-1)?.q).toBe('from:hayle deposit'))
  await expect
    .element(second.getByRole('region', { name: 'Agent answer' }))
    .not.toBeInTheDocument()
})
