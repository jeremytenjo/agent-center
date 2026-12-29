import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('video style settings for post clips', async () => {
  const { launched } = await launchDemoApp({})
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-video-style-settings-for-post-clips',
      fileName: 'raw-video-style-settings.mp4',
      setup: async ({ page }) => {
        await page.getByRole('tab', { name: 'Content Studio', exact: true }).click()
        const heading = page.getByRole('heading', { name: 'Content Studio', exact: true })
        await heading.waitFor({ timeout: 20_000 })
        await heading
          .locator('xpath=..')
          .getByRole('button', { name: 'Settings', exact: true })
          .click()
        const sections = page.getByRole('tablist', {
          name: 'Content Studio Settings sections',
        })
        await sections.waitFor({ timeout: 10_000 })
        await sections.getByRole('tab', { name: 'Video Style', exact: true }).click()
        await page
          .getByRole('switch', { name: 'Override global video style' })
          .waitFor({ timeout: 10_000 })
        await page.waitForTimeout(600)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1500)

        // Beat 1: toggle per-project override on.
        const toggle = page.getByRole('switch', { name: 'Override global video style' })
        await demo.click(toggle)
        const textarea = page.getByRole('textbox', { name: 'Project video style' })
        await textarea.waitFor({ timeout: 10_000 })
        await demo.pause(1200)

        // Beat 2: customize the project's video style prompt.
        await demo.click(textarea)
        await textarea.fill(
          'Keep storefront demo clips under 15 seconds with short, concrete captions in the bottom bar.',
        )
        await demo.pause(1400)

        // Beat 3: save the override to content/video-style.md.
        const save = page.getByRole('button', { name: 'Save', exact: true })
        await demo.click(save)
        await page
          .getByText(/content\/video-style\.md/)
          .first()
          .waitFor({ timeout: 10_000 })
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
