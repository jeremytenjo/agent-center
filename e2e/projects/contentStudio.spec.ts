import { expect, test } from '@playwright/test'

import { launchApp } from '../fixtures/launchApp/launchApp'

test('the desktop homepage has no app-level Content Studio', async () => {
  const { launched } = await launchApp({ openProject: false })
  const { window } = launched
  try {
    const pages = window.getByRole('navigation', { name: 'Agent Center pages' })
    await expect(pages.getByRole('tab', { name: 'Settings' })).toBeVisible()
    await expect(pages.getByRole('tab', { name: 'Content Studio' })).toHaveCount(0)
    await expect(pages.getByRole('link', { name: 'Content Studio' })).toHaveCount(0)
  } finally {
    await launched.close()
  }
})
