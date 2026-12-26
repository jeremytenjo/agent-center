import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { page } from 'vitest/browser'

import { NotificationPopover } from '../../src/app/shells/NotificationPopover/NotificationPopover'
import { type NotificationScopeView } from '../../src/app/shells/NotificationPopover/notificationSources/notificationSources'
import { type NotificationItem } from '../../src/app/shells/NotificationPopover/notificationSources/notificationSources'
import { PhoneHeader, PhoneLayout } from '../../src/app/shells/PhoneLayout/PhoneLayout'

const hoursAgo = (hours: number): string =>
  new Date(Date.now() - hours * 3_600_000).toISOString()

const mergeReview = (): NotificationItem => ({
  id: 'ntf-merge',
  kind: 'merge-review',
  featureId: 'in-thread-onboarding',
  agentId: 'review-agent',
  reviewId: 'rv-1',
  title: 'In-thread project onboarding is ready to merge',
  body: 'Its verified work is waiting for your approval. Approve the merge to put it on main.',
  dedupeKey: 'merge-review:in-thread-onboarding:abc',
  createdAt: hoursAgo(13),
})

const agentActivity = (): NotificationItem => ({
  id: 'ntf-activity',
  kind: 'agent-activity',
  featureId: 'in-thread-onboarding',
  agentId: 'builder',
  title: 'Builder finished its turn',
  body: 'In-thread project onboarding: it is done and ready for your review.',
  dedupeKey: 'agent-activity:in-thread-onboarding:builder:1',
  createdAt: hoursAgo(1),
})

/** An in-memory stand-in for the notification store behind both sources. */
function createInbox(seed: NotificationItem[]) {
  let items = seed.map((item) => ({ ...item }))
  const view = (includeArchived: boolean) => {
    const active = items.filter((item) => !item.archivedAt)
    return {
      notifications: includeArchived
        ? [...active, ...items.filter((item) => item.archivedAt)]
        : active,
      unreadCount: active.length,
    }
  }
  const setArchived = (props: { archived: boolean; ids?: string[] }) => {
    items = items.map((item) => {
      if (props.ids && !props.ids.includes(item.id)) return item
      if (props.archived) return { ...item, archivedAt: new Date().toISOString() }
      const { archivedAt: _archivedAt, ...rest } = item
      return rest
    })
  }
  return { view, setArchived, items: () => items }
}

type Inbox = ReturnType<typeof createInbox>

/** Text of a located element, read on each poll so it follows re-renders. */
const textOf = (locator: { element: () => Element }): string =>
  locator.element().textContent ?? ''

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

/** Serves `/api/notifications*` from an inbox, as the project API does. */
function stubProjectApi(props: { inbox: Inbox; failArchive?: boolean }) {
  const requests: { method: string; path: string; body?: unknown }[] = []
  mockApi(async ({ url: input, init }) => {
    const url = new URL(input, window.location.origin)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ method, path: url.pathname + url.search, body })
    if (url.pathname === '/api/notifications' && method === 'GET')
      return json(props.inbox.view(url.searchParams.get('includeArchived') === '1'))
    if (url.pathname === '/api/notifications/sync' && method === 'POST')
      return json(props.inbox.view(Boolean(body?.includeArchived)))
    if (url.pathname === '/api/notifications/read' && method === 'POST')
      return json({ ok: true })
    if (url.pathname === '/api/notifications/archive' && method === 'POST') {
      if (props.failArchive)
        return json({ error: { message: 'Notification store is locked.' } }, 409)
      props.inbox.setArchived({ archived: body.action === 'archive', ids: body.ids })
      return json(props.inbox.view(false))
    }
  })
  return { requests }
}

async function renderPopover(
  props: {
    scope?: NotificationScopeView
    source?: 'project' | 'desktop'
    placement?: 'rail' | 'titlebar' | 'phone'
  } = {},
) {
  const onOpen = vi.fn()
  const screen = await render(
    // A fresh cache per test, so one test's inbox never leaks into the next.
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <div className='relative flex w-96 justify-end p-4'>
        <NotificationPopover
          scope={props.scope ?? { kind: 'global' }}
          onOpen={onOpen}
          placement={props.placement ?? 'titlebar'}
          {...(props.source ? { source: props.source } : {})}
        />
      </div>
    </SWRConfig>,
  )
  return { screen, onOpen }
}

beforeEach(() => {
  delete window.agentCenterDesktop
})

afterEach(async () => {
  vi.unstubAllGlobals()
  delete window.agentCenterDesktop
  await page.viewport(1280, 800)
})

// Skipped while the phone header hides its bell (SHOW_PHONE_NOTIFICATIONS_BELL in PhoneLayout).
test.skip.each([
  [390, 844],
  [320, 480],
])(
  'phone inbox stays below its header and above navigation at %sx%s',
  async (width, height) => {
    await page.viewport(width, height)
    stubProjectApi({
      inbox: createInbox(
        Array.from({ length: 30 }, (_, index) => ({
          ...agentActivity(),
          id: `phone-${index}`,
          title: `Notification ${index + 1}`,
        })),
      ),
    })
    const screen = await render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <PhoneLayout tab='email'>
          <PhoneHeader title='Email' />
          <main className='min-h-0 flex-1 overflow-y-auto'>Email content</main>
        </PhoneLayout>
      </SWRConfig>,
    )
    const bell = screen.getByRole('button', { name: 'Open notifications, 30 unread' })
    await bell.click()
    const panel = screen.getByRole('dialog', { name: 'Notifications' })
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' })
    const list = panel.getByRole('list', { name: 'All agents notifications' })
    await expect.element(list.getByRole('listitem')).toHaveLength(30)
    await expect
      .poll(() => {
        const bounds = panel.element().getBoundingClientRect()
        const header = bell.element().closest('header')!.getBoundingClientRect()
        const nav = navigation.element().getBoundingClientRect()
        return (
          bounds.top >= header.bottom &&
          bounds.bottom <= nav.top &&
          bounds.left >= 0 &&
          bounds.right <= width
        )
      })
      .toBe(true)
    const scrollable = list.element()
    expect(scrollable.scrollHeight).toBeGreaterThan(scrollable.clientHeight)
    scrollable.scrollTop = scrollable.scrollHeight
    const last = list.getByRole('button', { name: /^Notification 30 / })
    await expect
      .poll(
        () =>
          last.element().getBoundingClientRect().bottom <=
          list.element().getBoundingClientRect().bottom + 1,
      )
      .toBe(true)
    await expect.element(panel.getByRole('button', { name: 'Archive all' })).toBeVisible()
    await bell.click()
    await expect.element(panel).not.toBeInTheDocument()
  },
)

test('the bell shows the unread count and the panel lists each notification', async () => {
  stubProjectApi({ inbox: createInbox([mergeReview(), agentActivity()]) })
  const { screen } = await renderPopover()

  const bell = screen.getByRole('button', { name: 'Open notifications, 2 unread' })
  await expect.element(bell).toBeVisible()
  await expect.element(bell).toHaveTextContent('2')
  await bell.click()

  const panel = screen.getByRole('dialog', { name: 'Notifications' })
  await expect
    .element(panel.getByRole('button', { name: /Inbox\s*2/ }))
    .toHaveAttribute('aria-pressed', 'true')
  const list = panel.getByRole('list', { name: 'All agents notifications' })
  await expect.element(list.getByRole('listitem')).toHaveLength(2)
  const merge = list.getByRole('button', {
    name: /^In-thread project onboarding is ready to merge/,
  })
  await expect.poll(() => textOf(merge)).toContain('Approve the merge to put it on main.')
  await expect.poll(() => textOf(merge)).toContain('Merge review')
  await expect.poll(() => textOf(merge)).toContain('13h ago')
  await expect
    .poll(() => textOf(list.getByRole('button', { name: /^Builder finished its turn/ })))
    .toContain('Agent activity')
  await expect.element(panel.getByRole('button', { name: 'Archive all' })).toBeVisible()
})

test('a bell with nothing unread has no badge and says so in the panel', async () => {
  stubProjectApi({ inbox: createInbox([]) })
  const { screen } = await renderPopover()
  const bell = screen.getByRole('button', { name: 'Open notifications' })
  await bell.click()
  await expect.element(screen.getByText('No notifications in this view.')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Archive all' }))
    .not.toBeInTheDocument()
  // Checked once the inbox has loaded, so an empty badge is not just a loading state.
  expect(textOf(bell)).toBe('')
})

test('the badge caps at 9+', async () => {
  const many = Array.from({ length: 12 }, (_, index) => ({
    ...agentActivity(),
    id: `ntf-${index}`,
    dedupeKey: `agent-activity:${index}`,
  }))
  stubProjectApi({ inbox: createInbox(many) })
  const { screen } = await renderPopover()
  await expect
    .element(screen.getByRole('button', { name: 'Open notifications, 12 unread' }))
    .toHaveTextContent('9+')
})

test('opening the panel asks the server to sync the visible scope', async () => {
  const { requests } = stubProjectApi({ inbox: createInbox([mergeReview()]) })
  const { screen } = await renderPopover({
    scope: { kind: 'agent', featureId: 'in-thread-onboarding', agentId: 'builder' },
    placement: 'rail',
  })
  await screen.getByRole('button', { name: /Open notifications/ }).click()
  await expect
    .element(screen.getByRole('list', { name: 'This agent notifications' }))
    .toBeVisible()
  await expect
    .poll(() => requests.filter((request) => request.path === '/api/notifications/sync'))
    .not.toHaveLength(0)
  const sync = requests.find((request) => request.path === '/api/notifications/sync')
  expect(sync?.body).toEqual({
    scope: { kind: 'agent', featureId: 'in-thread-onboarding', agentId: 'builder' },
    includeArchived: false,
  })
  expect(
    requests.some(
      (request) =>
        request.method === 'GET' &&
        request.path ===
          '/api/notifications?scope=agent&featureId=in-thread-onboarding&agentId=builder',
    ),
  ).toBe(true)
})

test('archiving one notification moves it to Archived, and restoring brings it back', async () => {
  const inbox = createInbox([mergeReview(), agentActivity()])
  const { requests } = stubProjectApi({ inbox })
  const { screen } = await renderPopover()
  await screen.getByRole('button', { name: /Open notifications/ }).click()
  const panel = screen.getByRole('dialog', { name: 'Notifications' })

  await panel.getByRole('button', { name: `Archive ${mergeReview().title}` }).click()
  await expect
    .element(screen.getByRole('button', { name: 'Open notifications, 1 unread' }))
    .toBeInTheDocument()
  await expect.element(panel.getByText(mergeReview().title)).not.toBeInTheDocument()
  expect(
    requests.find((request) => request.path === '/api/notifications/archive')?.body,
  ).toEqual({ action: 'archive', ids: ['ntf-merge'], scope: { kind: 'global' } })

  await panel.getByRole('button', { name: 'Archived' }).click()
  const restore = panel.getByRole('button', { name: `Restore ${mergeReview().title}` })
  await expect.element(restore).toBeVisible()
  await restore.click()
  await expect
    .element(screen.getByRole('button', { name: 'Open notifications, 2 unread' }))
    .toBeInTheDocument()
  expect(inbox.items().every((item) => !item.archivedAt)).toBe(true)
})

async function swipeLeft(target: Element) {
  const at = (type: string, x: number) => {
    const point = new Touch({ identifier: 1, target, clientX: x, clientY: 100 })
    target.dispatchEvent(
      new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: type === 'touchend' ? [] : [point],
        changedTouches: [point],
      }),
    )
  }
  at('touchstart', 300)
  at('touchmove', 280)
  at('touchmove', 200)
  // Release only once the row has re-rendered as armed.
  await expect
    .poll(
      () =>
        target.closest('li')?.querySelector<HTMLElement>('[data-swipe-progress]')?.dataset
          .swipeProgress,
    )
    .toBe('1.00')
  at('touchend', 200)
}

test('on a phone, swiping a notification left archives it', async () => {
  await page.viewport(390, 844)
  const inbox = createInbox([mergeReview(), agentActivity()])
  const { requests } = stubProjectApi({ inbox })
  const { screen, onOpen } = await renderPopover({ placement: 'phone' })
  await screen.getByRole('button', { name: /Open notifications/ }).click()
  const panel = screen.getByRole('dialog', { name: 'Notifications' })

  const row = panel.getByText(mergeReview().title)
  await expect.element(row).toBeVisible()
  await swipeLeft(row.element())
  await expect.element(panel.getByText(mergeReview().title)).not.toBeInTheDocument()
  expect(
    requests.find((request) => request.path === '/api/notifications/archive')?.body,
  ).toEqual({ action: 'archive', ids: ['ntf-merge'], scope: { kind: 'global' } })
  expect(onOpen).not.toHaveBeenCalled()
})

test('Archive all empties the inbox', async () => {
  const inbox = createInbox([mergeReview(), agentActivity()])
  stubProjectApi({ inbox })
  const { screen } = await renderPopover()
  await screen.getByRole('button', { name: /Open notifications/ }).click()
  await screen.getByRole('button', { name: 'Archive all' }).click()
  // Archiving everything asks first.
  await screen
    .getByRole('alertdialog', { name: 'Archive all notifications?' })
    .getByRole('button', { name: 'Archive all' })
    .click()
  await expect.element(screen.getByText('No notifications in this view.')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Open notifications' }))
    .toBeInTheDocument()
  expect(inbox.items().every((item) => item.archivedAt)).toBe(true)
})

test('a failed archive shows the server error and keeps the notification', async () => {
  stubProjectApi({ inbox: createInbox([mergeReview()]), failArchive: true })
  const { screen } = await renderPopover()
  await screen.getByRole('button', { name: /Open notifications/ }).click()
  const panel = screen.getByRole('dialog', { name: 'Notifications' })
  await panel.getByRole('button', { name: `Archive ${mergeReview().title}` }).click()
  await expect
    .poll(() => textOf(panel.getByRole('alert')))
    .toContain('Notification store is locked')
  await expect.element(panel.getByText(mergeReview().title)).toBeVisible()
})

test('choosing a notification opens it and closes the panel', async () => {
  stubProjectApi({ inbox: createInbox([mergeReview()]) })
  const { screen, onOpen } = await renderPopover()
  await screen.getByRole('button', { name: /Open notifications/ }).click()
  await screen
    .getByRole('button', { name: /^In-thread project onboarding is ready to merge/ })
    .click()
  expect(onOpen).toHaveBeenCalledTimes(1)
  expect(onOpen.mock.calls[0]?.[0]).toMatchObject({ id: 'ntf-merge', reviewId: 'rv-1' })
  await expect
    .element(screen.getByRole('dialog', { name: 'Notifications' }))
    .not.toBeInTheDocument()
})

test('an unreachable API shows the inbox as unavailable', async () => {
  mockApi(async ({ url }) => {
    if (url !== '/api/notifications/sync' && !url.startsWith('/api/notifications?'))
      return
    return json({ error: { message: 'Server stopped.' } }, 500)
  })
  const { screen } = await renderPopover()
  await screen.getByRole('button', { name: /Open notifications/ }).click()
  await expect
    .element(screen.getByText('Notifications unavailable: Server stopped.'))
    .toBeVisible()
})

test('the desktop source reads every project, tags each row, and archives by project', async () => {
  const inbox = createInbox([mergeReview()])
  let changed: (() => void) | undefined
  const listNotifications = vi.fn(
    async (props: { includeArchived: boolean; refresh: boolean }) => ({
      notifications: inbox.view(props.includeArchived).notifications.map((item) => ({
        ...item,
        projectName: 'agent-center',
        projectPath: '/projects/agent-center',
      })),
      unreadCount: inbox.view(false).unreadCount,
      errors: [{ projectName: 'broken-project', message: 'Invalid notifications.json' }],
    }),
  )
  const archiveNotifications = vi.fn(
    async (props: {
      archived: boolean
      items?: { projectPath: string; id: string }[]
    }) => {
      inbox.setArchived({
        archived: props.archived,
        ...(props.items ? { ids: props.items.map((item) => item.id) } : {}),
      })
    },
  )
  window.agentCenterDesktop = {
    isMac: true,
    listNotifications,
    archiveNotifications,
    markNotificationsRead: vi.fn(async () => undefined),
    onNotificationsChanged: (callback: () => void) => {
      changed = callback
      return () => {
        changed = undefined
      }
    },
  } as unknown as NonNullable<Window['agentCenterDesktop']>
  // The desktop source never calls the project API.
  const fetchSpy = mockApi(() => undefined)

  const { screen } = await renderPopover({ source: 'desktop' })
  const bell = screen.getByRole('button', { name: 'Open notifications, 1 unread' })
  await expect.element(bell).toBeVisible()
  // The host does its own background polling; the bell only reads.
  expect(listNotifications.mock.calls.every(([call]) => !call.refresh)).toBe(true)

  await bell.click()
  await expect
    .poll(() => listNotifications.mock.calls.some(([call]) => call.refresh))
    .toBe(true)
  const panel = screen.getByRole('dialog', { name: 'Notifications' })
  const list = panel.getByRole('list', { name: 'All projects notifications' })
  await expect
    .poll(() =>
      textOf(
        list.getByRole('button', {
          name: /^In-thread project onboarding is ready to merge/,
        }),
      ),
    )
    .toContain('agent-center·Merge review')
  await expect
    .element(panel.getByText('broken-project: notifications unavailable'))
    .toBeVisible()

  await panel.getByRole('button', { name: `Archive ${mergeReview().title}` }).click()
  expect(archiveNotifications).toHaveBeenCalledWith({
    archived: true,
    items: [{ projectPath: '/projects/agent-center', id: 'ntf-merge' }],
  })
  await expect
    .element(screen.getByRole('button', { name: 'Open notifications' }))
    .toBeInTheDocument()

  // A host change event (for example a new notification) refreshes the bell.
  inbox.setArchived({ archived: false })
  changed?.()
  await expect
    .element(screen.getByRole('button', { name: 'Open notifications, 1 unread' }))
    .toBeInTheDocument()
  expect(fetchSpy).not.toHaveBeenCalled()
})

afterEach(expectEveryRequestMocked)
