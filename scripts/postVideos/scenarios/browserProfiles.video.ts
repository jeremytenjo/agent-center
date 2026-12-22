import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('shared browser profiles', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-19-shared-browser-profiles',
      fileName: 'shared-browser-profiles.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          window.location.hash = '#/agent-center/settings/browser'
        })
        await page.getByRole('combobox', { name: 'Browser profile' }).waitFor()
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1500)
        await demo.moveTo(page.getByRole('combobox', { name: 'Browser profile' }))
        await demo.pause(1200)
        await demo.click(page.getByRole('button', { name: 'New profile' }))
        const dialog = page.getByRole('dialog', { name: 'New browser profile' })
        await demo.click(dialog.getByRole('textbox', { name: 'Profile name' }))
        await demo.type('Work')
        await demo.pause(500)
        await demo.click(dialog.getByRole('button', { name: 'Create & switch' }))
        await page.getByText('This project uses the "Work" profile.').waitFor()
        await demo.pause(3000)
      },
    })
  } finally {
    await launched.close()
  }
})
