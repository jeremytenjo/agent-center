import {
  stubApi as mockApi,
  expectEveryRequestMocked,
  phoneEmailBadgeResponse,
} from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { PhoneGlobalShell } from '../../src/app/shells/PhoneLayout/PhoneGlobalShell'
import { ProjectsPage } from '../../src/pages/ProjectsPage/ProjectsPage'

const originalUrl = window.location.href

afterEach(async () => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', originalUrl)
  await page.viewport(1280, 800)
})

test('on a phone, project search is a header button that opens a search sheet', async () => {
  await page.viewport(390, 844)
  window.history.replaceState(null, '', '/personal/')
  mockApi(async ({ url: input }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (input.startsWith('/gateway/notifications?'))
      return Response.json({ notifications: [], unreadCount: 0 })
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const path = new URL(String(input), window.location.origin).pathname
    if (path === '/gateway/projects')
      return Response.json({
        projects: [
          { id: '0123456789abcdef', name: 'alpha', available: true },
          { id: 'fedcba9876543210', name: 'beta', available: true },
        ],
      })
    if (path.endsWith('/api/health')) return Response.json({ root: '/work' })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <PhoneGlobalShell page='projects'>
        <ProjectsPage onCurrentProject={() => undefined} />
      </PhoneGlobalShell>
    </SWRConfig>,
  )
  await expect.element(screen.getByRole('button', { name: 'Open beta' })).toBeVisible()
  // No subtitle or search field on the page itself.
  expect(
    screen.getByText('Choose a project to open its agents and workspace.').query(),
  ).toBeNull()
  expect(screen.getByRole('searchbox', { name: 'Search projects' }).query()).toBeNull()

  const searchButton = screen.getByRole('button', { name: 'Search projects' })
  // It sits in the header, beside the notifications bell.
  expect(screen.getByRole('banner').element().contains(searchButton.element())).toBe(true)
  await searchButton.click()
  const sheet = screen.getByRole('dialog', { name: 'Search projects' })
  const field = sheet.getByRole('searchbox', { name: 'Search projects' })
  await expect.element(field).toHaveFocus()
  await userEvent.type(field, 'bet')
  await expect.element(sheet.getByRole('button', { name: 'Open beta' })).toBeVisible()
  expect(sheet.getByRole('button', { name: 'Open alpha' }).query()).toBeNull()

  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await expect.element(sheet).not.toBeInTheDocument()
  // Closing clears the search, so the page lists every project again.
  await expect.element(screen.getByRole('button', { name: 'Open alpha' })).toBeVisible()
  await searchButton.click()
  await expect.element(screen.getByRole('dialog').getByRole('searchbox')).toHaveValue('')
})

test('on a phone, a project list that cannot load explains how to reconnect', async () => {
  await page.viewport(390, 844)
  window.history.replaceState(null, '', '/personal/')
  const stubbed = mockApi(async ({ url: input }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (input.startsWith('/gateway/notifications?'))
      return Response.json({ notifications: [], unreadCount: 0 })
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const path = new URL(String(input), window.location.origin).pathname
    if (path.endsWith('/api/health')) return Response.json({ root: '/work' })
  })
  // Safari's TypeError when the Mac never answers, for example with Tailscale off.
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === '/gateway/projects'
      ? Promise.reject(new TypeError('Load failed'))
      : stubbed(input, init),
  )
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <PhoneGlobalShell page='projects'>
        <ProjectsPage onCurrentProject={() => undefined} />
      </PhoneGlobalShell>
    </SWRConfig>,
  )
  const alert = screen.getByRole('alert')
  await expect.element(alert.getByText('Can’t reach your Mac')).toBeVisible()
  await expect
    .element(alert.getByText(/Check that Tailscale is connected on this phone/))
    .toBeVisible()
  await expect.element(alert.getByRole('button', { name: /try again/i })).toBeVisible()
  expect(screen.getByText('TypeError: Load failed').query()).toBeNull()
})

afterEach(expectEveryRequestMocked)
