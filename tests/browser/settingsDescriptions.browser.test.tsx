import {
  stubApi as mockApi,
  expectEveryRequestMocked,
  phoneEmailBadgeResponse,
} from './utils/stubApi'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { PhoneGlobalShell } from '../../src/app/shells/PhoneLayout/PhoneGlobalShell'
import { AppSettingsPage } from '../../src/pages/AppSettingsPage/AppSettingsPage'
import { resetHostCapabilities } from '../../src/utils/host/host/hostCapabilities'
import { phoneCapabilities } from '../../src/modules/phoneAccess/core/phoneCapabilities/phoneCapabilities'

const originalUrl = window.location.href

afterEach(async () => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', originalUrl)
  resetHostCapabilities()
  await page.viewport(1280, 800)
})

test('paired phone settings offers every tab except the Mac-only ones', async () => {
  await page.viewport(390, 844)
  resetHostCapabilities()
  window.history.replaceState(null, '', '/personal/#/settings/ai-providers')
  const requests: string[] = []
  mockApi(async ({ url: input }) => {
    const emailBadge = phoneEmailBadgeResponse(input)
    if (emailBadge) return emailBadge
    if (input === '/gateway/host-update')
      return Response.json({ available: false, preparing: false, phase: 'idle' })
    if (input === '/gateway/session') return Response.json({ paired: true })
    if (input.startsWith('/gateway/notifications?'))
      return Response.json({ notifications: [], unreadCount: 0 })
    if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
      return Response.json({ notifications: [], unreadCount: 0 })
    if (input === '/gateway/capabilities') return Response.json(phoneCapabilities())
    const path = new URL(input, window.location.origin).pathname
    requests.push(path)
    return providerResponse(path)
  })
  const screen = await render(
    <PhoneGlobalShell page='settings'>
      <AppSettingsPage tab='ai-providers' />
    </PhoneGlobalShell>,
  )
  await expect
    .element(screen.getByRole('tab', { name: 'AI Providers' }))
    .toHaveAttribute('aria-selected', 'true')
  for (const name of ['Agent Types', 'Content Studio', 'Phone Access', 'Email', 'Debug'])
    await expect.element(screen.getByRole('tab', { name })).toBeVisible()
  for (const name of ['Permissions', 'Project Wheel'])
    await expect.element(screen.getByRole('tab', { name })).not.toBeInTheDocument()
  expect(requests.some((path) => path.includes('/api/provider-source'))).toBe(true)
})

describe.each([
  ['desktop', 1280, 800],
  ['phone', 390, 844],
] as const)('%s settings', (_name, width, height) => {
  test('AI providers shows one descriptive subtitle and the settings actions', async () => {
    await page.viewport(width, height)
    mockApi(async ({ url: input }) => {
      const emailBadge = phoneEmailBadgeResponse(input)
      if (emailBadge) return emailBadge
      if (input === '/gateway/host-update')
        return Response.json({ available: false, preparing: false, phase: 'idle' })
      if (input === '/gateway/session') return Response.json({ paired: true })
      if (input.startsWith('/gateway/notifications?'))
        return Response.json({ notifications: [], unreadCount: 0 })
      if (/^\/(?:personal\/)?api\/notifications(?:\/sync|\?.*)?$/.test(input))
        return Response.json({ notifications: [], unreadCount: 0 })
      if (input === '/gateway/capabilities') return Response.json(phoneCapabilities())
      const path = new URL(String(input), window.location.origin).pathname
      return providerResponse(path)
    })
    const settings = <AppSettingsPage tab='ai-providers' />
    const screen = await render(
      width < 768 ? (
        <PhoneGlobalShell page='settings'>{settings}</PhoneGlobalShell>
      ) : (
        settings
      ),
    )
    await expect
      .element(screen.getByRole('heading', { name: 'AI providers' }))
      .toBeVisible()
    await expect
      .element(screen.getByText('Provider accounts and models shared across projects.'))
      .toBeVisible()
    expect(
      screen
        .getByText('Shared provider accounts and model defaults across projects.')
        .query(),
    ).toBeNull()
    await expect
      .element(screen.getByRole('button', { name: 'Add provider' }))
      .toBeVisible()
  })
})

afterEach(expectEveryRequestMocked)

function providerResponse(path: string) {
  if (path === '/api/provider-source')
    return Response.json({
      scope: 'global',
      source: { type: 'global' },
      providerRoot: '/global',
      overriddenDefaults: [],
    })
  if (path === '/api/agent-models')
    return Response.json({
      codexAccountId: null,
      claudeAccount: 'machine',
      configuredProviders: [],
      defaultModelId: '',
      defaultEffort: '',
      commitMessageModelId: '',
      commitMessageEffort: '',
      guideModelId: '',
      guideEffort: '',
      planningModelId: '',
      planningEffort: '',
      providerDefaults: {},
      typeDefaults: {},
      models: [],
    })
  if (path === '/api/agent-models/available')
    return Response.json({ providers: {}, errors: {} })
  if (path === '/api/agent-types') return Response.json({ types: [] })
}
