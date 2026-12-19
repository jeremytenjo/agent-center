import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

/** Project settings' Browser tab: named profiles the desktop host keeps. */
test.describe('browser profiles', () => {
  let launched: LaunchedApp

  const openBrowserSettings = async () => {
    await launched.window.evaluate(() => {
      window.location.hash = '#/agent-center/settings/browser'
    })
    await expect(
      launched.window.getByRole('combobox', { name: 'Browser profile' }),
    ).toBeVisible()
  }

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('create, switch, and delete a named profile', async () => {
    const window = launched.window
    await openBrowserSettings()
    const profile = window.getByRole('combobox', { name: 'Browser profile' })
    await expect(profile).toHaveText('Default (shared across projects)')

    await window.getByRole('button', { name: 'New profile' }).click()
    const dialog = window.getByRole('dialog', { name: 'New browser profile' })
    await dialog.getByRole('textbox', { name: 'Profile name' }).fill('Work')
    await dialog.getByRole('button', { name: 'Create & switch' }).click()
    await expect(dialog).toBeHidden()
    await expect(profile).toHaveText('Work')
    await expect(window.getByText('This project uses the "Work" profile.')).toBeVisible()

    await profile.click()
    await window.getByRole('option', { name: 'Isolated (only this project)' }).click()
    await expect(profile).toHaveText('Isolated (only this project)')
    await expect(window.getByRole('button', { name: 'Use profile' })).toBeVisible()

    // The choice is kept by the host, not the page.
    await window.reload()
    await openBrowserSettings()
    await expect(profile).toHaveText('Isolated (only this project)')

    await window.getByRole('button', { name: 'Use profile' }).click()
    await expect(profile).toHaveText('Work')

    await window.getByRole('button', { name: 'Delete Work profile' }).click()
    await window
      .getByRole('alertdialog', { name: 'Delete “Work” browser profile?' })
      .getByRole('button', { name: 'Delete profile' })
      .click()
    await expect(
      window.getByText('No custom profiles yet.', { exact: false }),
    ).toBeVisible()
    // Deleting the active profile moves the project back to Default.
    await expect(profile).toHaveText('Default (shared across projects)')
  })

  test('a blank name cannot be created', async () => {
    const window = launched.window
    await openBrowserSettings()
    await window.getByRole('button', { name: 'New profile' }).click()
    const dialog = window.getByRole('dialog', { name: 'New browser profile' })
    await dialog.getByRole('textbox', { name: 'Profile name' }).fill('   ')
    await expect(dialog.getByRole('button', { name: 'Create & switch' })).toBeDisabled()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  })
})
