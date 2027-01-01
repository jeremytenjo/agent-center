import {
  stubApi as mockApi,
  expectEveryRequestMocked,
  phoneEmailBadgeResponse,
} from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { PhoneHeader, PhoneLayout } from '../../src/app/shells/PhoneLayout/PhoneLayout'
import {
  phonePageScroller,
  phoneScrollUnder,
} from '../../src/app/shells/PhoneLayout/phoneInsets'
import { PhoneGlobalShell } from '../../src/app/shells/PhoneLayout/PhoneGlobalShell'
import {
  PhoneProjectShell,
  phoneProjectSection,
} from '../../src/app/shells/PhoneLayout/PhoneProjectShell'
import { isPhoneLayout } from '../../src/utils/host/host/usePhoneLayout'
import { resetHostCapabilities } from '../../src/utils/host/host/hostCapabilities'
import { phoneCapabilities } from '../../src/modules/phoneAccess/core/phoneCapabilities/phoneCapabilities'

const originalUrl = window.location.href

function pairedProject() {
  resetHostCapabilities()
  window.history.replaceState(null, '', '/p/0123456789abcdef/')
  mockApi(async ({ url: input }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (input.startsWith('/gateway/notifications?'))
      return Response.json({ notifications: [], unreadCount: 0 })
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const path = new URL(input, window.location.origin).pathname
    if (path === '/gateway/capabilities') return Response.json(phoneCapabilities())
    if (path === '/gateway/projects')
      return Response.json({
        projects: [{ id: '0123456789abcdef', name: 'Project', available: true }],
      })
  })
}

afterEach(async () => {
  delete (window as { agentCenterDesktop?: unknown }).agentCenterDesktop
  window.history.replaceState(null, '', originalUrl)
  vi.unstubAllGlobals()
  resetHostCapabilities()
  await page.viewport(1280, 800)
})

test('the phone layout is for browsers on phone-sized screens, never the desktop app', async () => {
  await page.viewport(390, 844)
  expect(isPhoneLayout()).toBe(true)
  ;(window as { agentCenterDesktop?: unknown }).agentCenterDesktop = { isMac: true }
  expect(isPhoneLayout()).toBe(false)
  delete (window as { agentCenterDesktop?: unknown }).agentCenterDesktop
  await page.viewport(1280, 800)
  expect(isPhoneLayout()).toBe(false)
})

test('a project on a phone shows one section, and an open chat fills the screen', async () => {
  pairedProject()
  await page.viewport(390, 844)
  window.location.hash = '#/'
  const screen = await render(
    <PhoneProjectShell section='chat' rail={<p>Agents rail</p>}>
      <p>Page</p>
    </PhoneProjectShell>,
  )
  await expect.element(screen.getByText('Agents rail')).toBeVisible()
  expect(screen.getByText('Page').query()).toBeNull()
  await expect
    .element(screen.getByRole('tab', { name: 'Chat' }))
    .toHaveAttribute('aria-selected', 'true')
  // Features are rows in the chat list, as on desktop (D-06), not a section.
  await expect.element(screen.getByRole('tab', { name: 'HQ' })).toBeVisible()
  // A paired phone offers every section the desktop has.
  const tabs = screen
    .getByRole('tab')
    .elements()
    .map((tab) => tab.textContent)
  for (const name of ['Chat', 'HQ', 'Source Control', 'Files', 'Terminal', 'Settings'])
    expect(tabs).toContain(name)
  await expect
    .element(screen.getByRole('link', { name: 'Projects' }))
    .toHaveAttribute('aria-current', 'page')

  window.location.hash = '#/?conversation=abc-123'
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  await expect.element(screen.getByText('Agents rail')).toBeVisible()
  await expect
    .poll(() => screen.getByRole('navigation', { name: 'Main navigation' }).query())
    .toBeNull()
  expect(screen.getByRole('tab', { name: 'Chat' }).query()).toBeNull()

  window.location.hash = '#/'
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  await expect
    .element(screen.getByRole('navigation', { name: 'Main navigation' }))
    .toBeVisible()
})

test('other sections show their page, and switching sections changes the route', async () => {
  pairedProject()
  await page.viewport(390, 844)
  window.location.hash = '#/hq'
  const screen = await render(
    <PhoneProjectShell section='hq' rail={<p>Agents rail</p>}>
      <p>HQ page</p>
    </PhoneProjectShell>,
  )
  await expect.element(screen.getByText('HQ page')).toBeVisible()
  expect(screen.getByText('Agents rail').query()).toBeNull()
  await screen.getByRole('tab', { name: 'Chat' }).click()
  await expect.poll(() => window.location.hash).toBe('#/')
})

test('a project section scrolls under the header, with the sections floating in it', async () => {
  pairedProject()
  await page.viewport(390, 844)
  const screen = await render(
    <PhoneProjectShell section='hq' rail={<p>Agents rail</p>}>
      <p>HQ page</p>
    </PhoneProjectShell>,
  )
  await expect.element(screen.getByText('HQ page')).toBeVisible()
  const header = screen.getByRole('banner').element()
  expect(header.contains(screen.getByRole('tab', { name: 'HQ' }).element())).toBe(true)
  const main = screen.getByRole('main').element()
  expect(main.getBoundingClientRect().top).toBe(0)
  await expect
    .poll(() => getComputedStyle(main).paddingTop)
    .toBe(`${Math.round(header.getBoundingClientRect().height)}px`)
})

test('a paired phone opens any project panel through a deep link', async () => {
  pairedProject()
  await page.viewport(390, 844)
  const screen = await render(
    <PhoneProjectShell section='files' rail={<p>Agents rail</p>}>
      <p>Project files</p>
    </PhoneProjectShell>,
  )
  await expect.element(screen.getByText('Project files')).toBeVisible()
  await expect
    .element(screen.getByRole('tab', { name: 'Files' }))
    .toHaveAttribute('aria-selected', 'true')
})

test('a panel the gateway does not offer shows the Mac-only notice', async () => {
  pairedProject()
  mockApi(async ({ url: input }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (input.startsWith('/gateway/notifications?'))
      return Response.json({ notifications: [], unreadCount: 0 })
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const path = new URL(input, window.location.origin).pathname
    if (path === '/gateway/capabilities')
      return Response.json({ project: ['conversations.read'], personal: [] })
  })
  await page.viewport(390, 844)
  const screen = await render(
    <PhoneProjectShell section='files' rail={<p>Agents rail</p>}>
      <p>Private files</p>
    </PhoneProjectShell>,
  )
  await expect.element(screen.getByText('Finish this on your Mac')).toBeVisible()
  await expect.element(screen.getByText('Private files')).not.toBeInTheDocument()
})

test('the features route opens the chat; a feature detail is a page of its own', () => {
  expect(phoneProjectSection({ name: 'features' })).toBe('chat')
  expect(phoneProjectSection({ name: 'home' })).toBe('chat')
  expect(phoneProjectSection({ name: 'hq' })).toBe('hq')
  expect(
    phoneProjectSection({ name: 'feature', featureId: 'f-1', tab: 'summary' }),
  ).toBeNull()
})

test('the header and navigation float over a page that scrolls under them', async () => {
  pairedProject()
  await page.viewport(390, 844)
  const content = (scrollUnder: boolean) => {
    const under = phoneScrollUnder(scrollUnder)
    return (
      <PhoneLayout tab='email'>
        <PhoneHeader title='Email' />
        <main {...under} className={`min-h-0 flex-1 overflow-y-auto ${under.className}`}>
          Page
        </main>
      </PhoneLayout>
    )
  }
  const screen = await render(content(true))
  const header = screen.getByRole('banner').element()
  const nav = screen.getByRole('navigation', { name: 'Main navigation' }).element()
  const main = screen.getByRole('main').element()
  const phoneContent = document.querySelector('[data-phone-content]')!
  await expect
    .poll(() => getComputedStyle(main).paddingTop)
    .toBe(`${Math.round(header.getBoundingClientRect().height)}px`)
  expect(getComputedStyle(main).paddingBottom).toBe(
    `${Math.round(nav.getBoundingClientRect().height)}px`,
  )
  expect(main.getBoundingClientRect().top).toBe(0)
  expect(getComputedStyle(phoneContent).paddingTop).toBe('0px')

  await screen.rerender(content(false))
  await expect
    .poll(() => getComputedStyle(phoneContent).paddingTop)
    .toBe(`${Math.round(header.getBoundingClientRect().height)}px`)
  expect(
    screen.getByRole('main').element().getBoundingClientRect().top,
  ).toBeGreaterThanOrEqual(header.getBoundingClientRect().bottom - 1)
})

test('a page with its own scroller hands it to the shell, which scrolls under the header', async () => {
  pairedProject()
  await page.viewport(390, 844)
  window.history.replaceState(null, '', '/personal/')
  const screen = await render(
    <PhoneGlobalShell page='settings'>
      <div className={`flex flex-col ${phonePageScroller(true)}`}>
        <div style={{ height: 2000 }}>Settings content</div>
      </div>
    </PhoneGlobalShell>,
  )
  await expect.element(screen.getByText('Settings content')).toBeInTheDocument()
  const main = screen.getByRole('main').element()
  const header = screen.getByRole('banner').element()
  expect(main.scrollHeight).toBeGreaterThan(main.clientHeight)
  main.scrollTop = 200
  // The content now runs behind the translucent header.
  expect(
    screen.getByText('Settings content').element().getBoundingClientRect().top,
  ).toBeLessThan(header.getBoundingClientRect().bottom)
})

test('hiding the bottom bar keeps a header the page renders', async () => {
  pairedProject()
  await page.viewport(390, 844)
  const screen = await render(
    <PhoneLayout tab='email' hideBottomBar>
      <PhoneHeader title='Email' />
      <p>Thread</p>
    </PhoneLayout>,
  )
  await expect.element(screen.getByRole('heading', { name: 'Email' })).toBeVisible()
  expect(screen.getByRole('navigation', { name: 'Main navigation' }).query()).toBeNull()
})

test('an email chat clears the status bar with its email thread still mounted', async () => {
  pairedProject()
  await page.viewport(390, 844)
  const screen = await render(
    <PhoneLayout tab='email' hideNavigation>
      <header>Email agent chat</header>
      <div hidden>
        <section {...phoneScrollUnder(true)}>Email thread</section>
      </div>
    </PhoneLayout>,
  )
  const phoneContent = document.querySelector('[data-phone-content]') as HTMLElement
  // Chromium's desktop runner has no status bar, so simulate its inset.
  phoneContent.style.setProperty('--phone-top-inset', '59px')
  await expect.element(screen.getByText('Email agent chat')).toBeVisible()
  expect(getComputedStyle(phoneContent).paddingTop).toBe('59px')
  expect(
    screen.getByText('Email agent chat').element().getBoundingClientRect().top,
  ).toBeGreaterThanOrEqual(59)
})

afterEach(expectEveryRequestMocked)

test('the Email tab shows how many inbox threads are unread across accounts', async () => {
  resetHostCapabilities()
  await page.viewport(390, 844)
  const unread = (id: string) => ({ id, unread: true })
  mockApi(async ({ url: input }) => {
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    const url = new URL(input, window.location.origin)
    if (url.pathname === '/api/email/accounts')
      return Response.json({ accounts: [{ id: 'a' }, { id: 'b' }], detectedClis: [] })
    if (url.pathname === '/api/email/threads') {
      expect(url.searchParams.get('folder')).toBe('unread')
      return Response.json(
        url.searchParams.get('accountId') === 'a'
          ? { threads: [unread('1'), unread('2')] }
          : { threads: [unread('3')], nextPageToken: 'next' },
      )
    }
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <PhoneLayout tab='projects'>
        <PhoneHeader title='Projects' />
      </PhoneLayout>
    </SWRConfig>,
  )
  const email = screen.getByRole('link', { name: /Email/ })
  await expect.element(email.getByLabelText('3+ unread')).toHaveTextContent('3+')
})
