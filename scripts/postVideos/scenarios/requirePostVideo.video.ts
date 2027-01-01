import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const TEXT_ONLY_SCHEDULED_POST = `---
title: Storefront launch notes
type: development-update
status: draft
id: 9b71d6e8-1c23-4f4a-8d56-0e9a1b2c3d4e
schemaVersion: 1
createdAt: 2026-12-31T15:00:00.000Z
updatedAt: 2026-12-31T15:00:00.000Z
description: Faster storefront product pages with instant image preloading.
tags:
  - storefront
schedule:
  - destination: x
    account: x:@storefront_dev
    scheduledAt: 2027-01-10T15:00:00-05:00
  - destination: portfolio
    scheduledAt: 2027-01-10T15:00:00-05:00
---
Storefront product pages now preload gallery images on hover so switching colors feels instant.
`

test('require a video before scheduling or publishing a post', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'content/posts/2026-12-31-storefront-launch-notes/index.md':
        TEXT_ONLY_SCHEDULED_POST,
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-31-require-a-video-before-scheduling-or-publishing',
      fileName: 'raw-require-post-video.mp4',
      setup: async ({ page }) => {
        await page.getByRole('tab', { name: 'Content Studio', exact: true }).click()
        await page.getByText('Planned schedule').first().waitFor({ timeout: 20_000 })
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        // Beat 1: show the Planned schedule card blocking sends without a video.
        const warning = page
          .getByText('Add a video to this post before scheduling or publishing it.')
          .first()
        await warning.waitFor({ timeout: 10_000 })
        await demo.pause(2200)

        // Beat 2: hover over the warning to highlight the refusal reason.
        await demo.moveTo(warning)
        await demo.pause(2000)

        // Beat 3: open the draft post to show it has no video attached yet.
        await demo.click(page.getByText('Storefront launch notes').first())
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
  }
})
