import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('always-visible Scheduled lane in the agents sidebar', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-31-nightly-runs-and-scheduled-publishes-under-scheduled',
      fileName: 'raw-scheduled-lane-sidebar.mp4',
      setup: async ({ page }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        const back = rail.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        await demo.pause(1500)

        // Beat 1: click the always-visible Scheduled button in the agents rail.
        const scheduledBtn = rail.getByRole('button', { name: /Scheduled/ }).first()
        await scheduledBtn.waitFor({ timeout: 10_000 })
        await demo.click(scheduledBtn)
        await demo.pause(2400)

        // Beat 2: click Scheduled again to return to All agents.
        await demo.click(scheduledBtn)
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
