import { afterEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'

import {
  PhoneProjectShell,
  phoneProjectSection,
} from '../../src/components/PhoneLayout/PhoneProjectShell'
import { isPhoneLayout } from '../../src/lib/host/usePhoneLayout'

afterEach(async () => {
  delete (window as { agentCenterDesktop?: unknown }).agentCenterDesktop
  window.location.hash = ''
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
  expect(
    screen
      .getByRole('tab')
      .elements()
      .map((tab) => tab.textContent),
  ).toEqual(['Chat', 'HQ'])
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

test('the features route opens the chat; a feature detail is a page of its own', () => {
  expect(phoneProjectSection({ name: 'features' })).toBe('chat')
  expect(phoneProjectSection({ name: 'home' })).toBe('chat')
  expect(phoneProjectSection({ name: 'hq' })).toBe('hq')
  expect(
    phoneProjectSection({ name: 'feature', featureId: 'f-1', tab: 'summary' }),
  ).toBeNull()
})
