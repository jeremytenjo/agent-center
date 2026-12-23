import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { ProjectRightSidebar } from '../../src/app/shells/ProjectRightSidebar/ProjectRightSidebar'
import {
  DEFAULT_RIGHT_SIDEBAR_WIDTH,
  MIN_RIGHT_SIDEBAR_WIDTH,
  PROJECT_RIGHT_SIDEBAR_WIDTH_KEY,
} from '../../src/app/shells/ProjectRightSidebar/useProjectRightSidebarWidth/useProjectRightSidebarWidth'

const email = vi.hoisted(() => ({ fail: false }))
vi.mock('../../src/pages/EmailPage/EmailPage', () => ({
  EmailPage: (props: { compact?: boolean; embedded?: boolean }) => {
    if (email.fail) throw new Error('Mailbox unavailable')
    return (
      <div
        data-testid='mock-email-client'
        data-compact={String(Boolean(props.compact))}
        data-embedded={String(Boolean(props.embedded))}
      >
        Email content
      </div>
    )
  },
}))

vi.mock('../../src/pages/GlobalBrowserPage/GlobalBrowserPage', () => ({
  GlobalBrowserPage: (props: { embedded?: boolean }) => (
    <div
      data-testid='mock-global-browser'
      data-embedded={String(Boolean(props.embedded))}
    >
      Browser content
    </div>
  ),
}))

vi.mock(
  '../../src/modules/conversations/ui/PersonalAssistantSidebar/PersonalAssistantSidebar',
  () => ({
    PersonalAssistantSidebar: (props: {
      embedded?: boolean
      conversationId?: string
    }) => (
      <div
        data-testid='mock-pa-sidebar'
        data-embedded={String(Boolean(props.embedded))}
        data-conversation={props.conversationId ?? ''}
      >
        Personal Assistant chat
      </div>
    ),
  }),
)

vi.mock('../../src/pages/PersonalAssistantPage/PersonalAssistantPage', () => ({
  PersonalAssistantPage: (props: { onOpenConversation?: (id: string) => void }) => (
    <div data-testid='mock-jobs-panel'>
      <button type='button' onClick={() => props.onOpenConversation?.('pa-conv-1')}>
        Open PA conversation
      </button>
    </div>
  ),
}))

vi.mock('../../src/pages/AppSettingsPage/AppSettingsPage', () => ({
  AppSettingsPage: (props: { tab: string; onTabChange?: (tab: string) => void }) => (
    <div data-testid='mock-app-settings' data-tab={props.tab}>
      <button type='button' onClick={() => props.onTabChange?.('email')}>
        Switch to Email settings
      </button>
    </div>
  ),
}))

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
})

test('shows icon-only rail initially and opens, switches, and closes root page panels', async () => {
  const screen = await render(
    <div className='h-screen w-screen'>
      <ProjectRightSidebar />
    </div>,
  )

  const nav = screen.getByRole('navigation', { name: 'Root pages' })
  await expect.element(nav).toBeVisible()

  const emailBtn = screen.getByRole('button', { name: 'Email' })
  const browserBtn = screen.getByRole('button', { name: 'Browser' })
  const paBtn = screen.getByRole('button', { name: 'Personal Assistant' })
  const settingsBtn = screen.getByRole('button', { name: 'Settings' })

  await expect.element(emailBtn).toHaveAttribute('aria-pressed', 'false')
  await expect.element(browserBtn).toHaveAttribute('aria-pressed', 'false')
  await expect.element(paBtn).toHaveAttribute('aria-pressed', 'false')
  await expect.element(settingsBtn).toHaveAttribute('aria-pressed', 'false')
  expect(document.querySelector('aside')).toBeNull()

  // Open Email
  await userEvent.click(emailBtn)
  await expect.element(emailBtn).toHaveAttribute('aria-pressed', 'true')
  await expect.element(screen.getByTestId('mock-email-client')).toBeVisible()
  await expect
    .element(screen.getByTestId('mock-email-client'))
    .toHaveAttribute('data-compact', 'true')

  // Switch to Browser
  await userEvent.click(browserBtn)
  await expect.element(browserBtn).toHaveAttribute('aria-pressed', 'true')
  await expect.element(emailBtn).toHaveAttribute('aria-pressed', 'false')
  await expect.element(screen.getByTestId('mock-global-browser')).toBeVisible()
  await expect
    .element(screen.getByTestId('mock-global-browser'))
    .toHaveAttribute('data-embedded', 'true')

  // Switch to Personal Assistant and toggle Chat / Jobs
  await userEvent.click(paBtn)
  await expect.element(screen.getByTestId('mock-pa-sidebar')).toBeVisible()
  await userEvent.click(screen.getByRole('tab', { name: 'Jobs' }))
  await expect.element(screen.getByTestId('mock-jobs-panel')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Open PA conversation' }))
  await expect
    .element(screen.getByTestId('mock-pa-sidebar'))
    .toHaveAttribute('data-conversation', 'pa-conv-1')

  // Switch to Settings and verify local tab switching (does not navigate hash)
  const initialHash = window.location.hash
  await userEvent.click(settingsBtn)
  await expect.element(screen.getByTestId('mock-app-settings')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Switch to Email settings' }))
  await expect
    .element(screen.getByTestId('mock-app-settings'))
    .toHaveAttribute('data-tab', 'email')
  expect(window.location.hash).toBe(initialHash)

  // Clicking active icon again closes the sidebar
  await userEvent.click(settingsBtn)
  await expect.element(settingsBtn).toHaveAttribute('aria-pressed', 'false')
  expect(document.querySelector('aside')).toBeNull()
})

test('resizes the right sidebar with keyboard and persists width', async () => {
  localStorage.setItem(
    PROJECT_RIGHT_SIDEBAR_WIDTH_KEY,
    String(DEFAULT_RIGHT_SIDEBAR_WIDTH),
  )

  const screen = await render(
    <div className='h-screen w-screen'>
      <ProjectRightSidebar />
    </div>,
  )

  await userEvent.click(screen.getByRole('button', { name: 'Email' }))

  const separator = screen.getByRole('separator', { name: 'Resize the right sidebar' })
  await expect.element(separator).toBeVisible()

  const initialWidth = Number(separator.element().getAttribute('aria-valuenow'))
  expect(initialWidth).toBeGreaterThanOrEqual(MIN_RIGHT_SIDEBAR_WIDTH)

  ;(separator.element() as HTMLElement).focus()
  await userEvent.keyboard('{ArrowLeft}')
  const widened = Number(separator.element().getAttribute('aria-valuenow'))
  expect(widened).toBeGreaterThanOrEqual(initialWidth)

  await userEvent.keyboard('{Home}')
  await expect
    .element(separator)
    .toHaveAttribute('aria-valuenow', String(MIN_RIGHT_SIDEBAR_WIDTH))
  expect(localStorage.getItem(PROJECT_RIGHT_SIDEBAR_WIDTH_KEY)).toBe(
    String(MIN_RIGHT_SIDEBAR_WIDTH),
  )
})

test('a failed panel can retry and does not disable the other destinations', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const screen = await render(
      <div className='h-screen w-screen'>
        <ProjectRightSidebar />
      </div>,
    )
    email.fail = true
    await screen.getByRole('button', { name: 'Email' }).click()
    await expect.element(screen.getByText('Email could not be shown')).toBeVisible()
    email.fail = false
    await screen.getByRole('button', { name: 'Try again' }).click()
    await expect.element(screen.getByTestId('mock-email-client')).toBeVisible()
    await screen.getByRole('button', { name: 'Email' }).click()
    email.fail = true
    await screen.getByRole('button', { name: 'Email' }).click()
    await expect.element(screen.getByText('Mailbox unavailable')).toBeVisible()
    await screen.getByRole('button', { name: 'Browser' }).click()
    await expect.element(screen.getByTestId('mock-global-browser')).toBeVisible()
    await expect.element(screen.getByRole('alert')).not.toBeInTheDocument()
  } finally {
    email.fail = false
    log.mockRestore()
  }
})
