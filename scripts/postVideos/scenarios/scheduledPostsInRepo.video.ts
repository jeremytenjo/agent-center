import { test } from '@playwright/test'

import { answerDialog } from '../../../e2e/fixtures/managerTurns/managerTurns'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const SCHEDULED_POST = `---
title: Storefront checkout redesign
type: development-update
status: approved
id: 2a61c5c7-98b3-4c1b-9464-e0a4d0e6d211
schemaVersion: 1
createdAt: 2026-12-28T16:00:00.000Z
updatedAt: 2026-12-28T16:00:00.000Z
description: Faster one-page checkout with saved shipping addresses.
tags:
  - storefront
schedule:
  - destination: x
    account: x:@storefront_dev
    scheduledAt: 2026-12-30T15:00:00-05:00
  - destination: portfolio
    scheduledAt: 2026-12-30T15:00:00-05:00
---
Streamlined the storefront checkout into one page with saved shipping addresses.
`

test('scheduled posts that travel with your repo', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'content/posts/2026-12-29-storefront-checkout-redesign/index.md': SCHEDULED_POST,
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-scheduled-posts-that-travel-with-your-repo',
      fileName: 'raw-scheduled-posts-in-repo.mp4',
      setup: async ({ page }) => {
        await page.getByRole('tab', { name: 'Content Studio', exact: true }).click()
        await page.getByText('Planned schedule').first().waitFor({ timeout: 20_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        // Beat 1: show the Planned schedule card read from post front matter.
        await demo.pause(2400)

        // Beat 2: open Content Studio Settings > Scheduling.
        const heading = page.getByRole('heading', { name: 'Content Studio', exact: true })
        await demo.click(
          heading
            .locator('xpath=..')
            .getByRole('button', { name: 'Settings', exact: true }),
        )
        const sections = page.getByRole('tablist', {
          name: 'Content Studio Settings sections',
        })
        await sections.waitFor({ timeout: 10_000 })
        await demo.click(sections.getByRole('tab', { name: 'Scheduling', exact: true }))
        const toggle = page.getByRole('switch', {
          name: 'Publish this project’s scheduled posts from this Mac',
        })
        await toggle.waitFor({ timeout: 10_000 })
        await demo.pause(1600)

        // Beat 3: toggle per-Mac publishing off and back on.
        await answerDialog({ launched, button: 1 })
        await demo.click(toggle)
        await demo.pause(1500)
        await answerDialog({ launched, button: 1 })
        await demo.click(toggle)
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
