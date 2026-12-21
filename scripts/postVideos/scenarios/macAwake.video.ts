import { test, expect } from '@playwright/test'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
test('keep awake validation', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-19-making-an-electron-app-a-real-macos-resident',
      fileName: 'keep-awake.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/settings/permissions'
        })
        await page
          .getByRole('switch', { name: 'Keep Mac awake' })
          .scrollIntoViewIfNeeded()
      },
      scenario: async ({ page, demo }) => {
        const toggle = page.getByRole('switch', { name: 'Keep Mac awake' })
        await demo.pause(1800)
        await demo.click(toggle)
        await expect(toggle).toBeChecked()
        await demo.pause(2200)
        await demo.click(page.getByRole('button', { name: 'Validate', exact: true }))
        await page
          .getByText(/Validated\./)
          .first()
          .waitFor()
        await demo.pause(2700)
        await demo.click(toggle)
        await demo.pause(1400)
      },
    })
  } finally {
    await launched.close()
  }
})
