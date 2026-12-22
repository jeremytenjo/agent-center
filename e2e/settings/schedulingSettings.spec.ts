import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import { answerDialog, askedDialogs } from '../fixtures/managerTurns/managerTurns'

/**
 * Automatic scheduling of agent publishing plans is on by default. Turning it
 * off or on goes through the desktop host's native confirmation before the
 * project server writes the setting.
 */
test.describe('automatic scheduling setting', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    await launched.window.evaluate(() => {
      window.location.hash = '#/settings/content-studio/scheduling'
    })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('is on by default, and cancelling the confirmation keeps it on', async () => {
    const toggle = launched.window.getByRole('switch', {
      name: 'Schedule planned posts automatically',
    })
    await expect(toggle).toBeChecked()
    await answerDialog({ launched, button: 0 })
    await toggle.click()
    await expect
      .poll(() => askedDialogs(launched))
      .toEqual(['Confirm planned posts yourself?'])
    await expect(toggle).toBeEnabled()
    await expect(toggle).toBeChecked()
  })

  test('confirming turns it off, and turning it back on asks again', async () => {
    const toggle = launched.window.getByRole('switch', {
      name: 'Schedule planned posts automatically',
    })
    await answerDialog({ launched, button: 1 })
    await toggle.click()
    await expect(toggle).not.toBeChecked()

    await answerDialog({ launched, button: 1 })
    await toggle.click()
    await expect
      .poll(async () => (await askedDialogs(launched)).at(-1))
      .toBe('Schedule planned posts automatically?')
    await expect(toggle).toBeChecked()
  })
})
