import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'

test('the desktop homepage opens the app-level Content Studio', async () => {
  const { launched } = await launchApp({ openProject: false })
  const { app, window } = launched
  try {
    await window.getByRole('link', { name: 'Content Studio' }).click()

    await expect(window).toHaveURL(/#\/content-studio$/)
    await expect(window.getByRole('heading', { name: 'Content Studio' })).toBeVisible()
    await expect(window.getByRole('combobox', { name: 'Project scope' })).toHaveText(
      'All projects',
    )
    expect(app.windows()).toEqual([window])

    await window.getByRole('link', { name: 'Projects', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Projects' })).toBeVisible()
  } finally {
    await launched.close()
  }
})
