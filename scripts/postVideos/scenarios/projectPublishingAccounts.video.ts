import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('choose which accounts each project publishes to', async () => {
  const { launched } = await launchDemoApp({})
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-choose-which-accounts-each-project-publishes-to',
      fileName: 'raw-project-publishing-accounts.mp4',
      setup: async ({ page }) => {
        // Seed one fictional global X account via the desktop publishing bridge.
        await page.evaluate(async () => {
          const bridge = (
            window as unknown as {
              agentCenterDesktop?: {
                confirmPublishing?: (req: Record<string, unknown>) => Promise<unknown>
              }
            }
          ).agentCenterDesktop
          await bridge?.confirmPublishing?.({
            operation: 'connect-browser',
            destination: 'x',
            username: '@storefront_dev',
            ownership: 'personal',
          })
        })
        await page.getByRole('tab', { name: 'Content Studio', exact: true }).click()
        const heading = page.getByRole('heading', { name: 'Content Studio', exact: true })
        await heading.waitFor({ timeout: 20_000 })
        await heading
          .locator('xpath=..')
          .getByRole('button', { name: 'Settings', exact: true })
          .click()
        const useBtn = page.getByRole('button', {
          name: /Use @storefront_dev on .* in this project/,
        })
        await useBtn.waitFor({ timeout: 15_000 })
        await page.waitForTimeout(600)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1500)

        // Beat 1: opt the global account into this project.
        const useBtn = page.getByRole('button', {
          name: /Use @storefront_dev on .* in this project/,
        })
        await demo.click(useBtn)
        await page
          .getByText('Global', { exact: true })
          .first()
          .waitFor({ timeout: 10_000 })
        await demo.pause(2200)

        // Beat 2: remove it from this project only (stays available globally).
        const removeBtn = page.getByRole('button', {
          name: /Remove @storefront_dev from/,
        })
        await demo.click(removeBtn)
        await useBtn.waitFor({ timeout: 10_000 })
        await demo.pause(2200)
      },
    })
  } finally {
    await launched.close()
  }
})
