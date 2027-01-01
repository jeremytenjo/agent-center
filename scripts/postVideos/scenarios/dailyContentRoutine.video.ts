import { test } from '@playwright/test'

import { answerDialog } from '../../../e2e/fixtures/managerTurns/managerTurns'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('daily content routine and cross-project queue', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-31-daily-content-routine-and-cross-project-queue',
      fileName: 'raw-daily-content-routine.mp4',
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
        await sections.getByRole('tab', { name: 'Scheduling', exact: true }).click()
        await page.getByRole('switch', { name: 'Daily automation' }).waitFor({
          timeout: 10_000,
        })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        // Beat 1: show the default 23:30 generation time and three posting slots.
        await demo.pause(1800)

        // Beat 2: enable Daily automation for this project.
        const dailySwitch = page.getByRole('switch', { name: 'Daily automation' })
        await demo.click(dailySwitch)
        await demo.pause(1400)

        // Beat 3: scroll to Save routine and save with confirmation.
        const saveBtn = page.getByRole('button', { name: 'Save routine', exact: true })
        await saveBtn.scrollIntoViewIfNeeded()
        await demo.pause(800)
        await answerDialog({ launched, button: 1 })
        await demo.click(saveBtn)
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
