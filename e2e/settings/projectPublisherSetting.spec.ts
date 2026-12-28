import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import { answerDialog, askedDialogs } from '../fixtures/managerTurns/managerTurns'

/**
 * A project's planned posts are committed, so each Mac chooses whether it
 * publishes them. The switch is on by default and changing it goes through the
 * desktop host's native confirmation before the project server writes it.
 */
test.describe('publish this project from this Mac', () => {
  let launched: LaunchedApp

  const openScheduling = async () => {
    const window = launched.window
    const sections = window.getByRole('tablist', {
      name: 'Content Studio Settings sections',
    })
    if (!(await sections.isVisible())) {
      await window.getByRole('tab', { name: 'Content Studio', exact: true }).click()
      const heading = window.getByRole('heading', { name: 'Content Studio', exact: true })
      await expect(heading).toBeVisible()
      // Content Studio's own Settings button sits beside its heading; the Agent
      // Center pages rail has another one.
      await heading
        .locator('xpath=..')
        .getByRole('button', { name: 'Settings', exact: true })
        .click()
    }
    await sections.getByRole('tab', { name: 'Scheduling', exact: true }).click()
    return window.getByRole('switch', {
      name: 'Publish this project’s scheduled posts from this Mac',
    })
  }

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('is on by default, and cancelling the confirmation keeps it on', async () => {
    const toggle = await openScheduling()
    await expect(toggle).toBeChecked()
    await answerDialog({ launched, button: 0 })
    await toggle.click()
    await expect
      .poll(() => askedDialogs(launched))
      .toEqual(['Stop publishing this project’s scheduled posts from this Mac?'])
    await expect(toggle).toBeEnabled()
    await expect(toggle).toBeChecked()
  })

  test('confirming turns it off for this Mac, and it stays off after a reload', async () => {
    const toggle = await openScheduling()
    await answerDialog({ launched, button: 1 })
    await toggle.click()
    await expect(toggle).not.toBeChecked()

    await launched.window.reload()
    const reloaded = await openScheduling()
    await expect(reloaded).not.toBeChecked()

    await answerDialog({ launched, button: 1 })
    await reloaded.click()
    await expect
      .poll(async () => (await askedDialogs(launched)).at(-1))
      .toBe('Publish this project’s scheduled posts from this Mac?')
    await expect(reloaded).toBeChecked()
  })
})
