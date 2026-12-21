import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

/** A rate limit that ends the turn after the agent already wrote useful findings. */
const limit = "You've hit your 5-hour limit · resets 5:20pm"

test('keep the reply when an agent turn fails', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'mobile pages',
        title: 'Audit mobile pages',
        chunks: [
          'Auditing the mobile pages at 375px.',
          '**Checkout:** the promo code field overflows the card.',
          '**Account:** the order history table needs horizontal scroll.',
        ],
        error: limit,
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-20-keep-the-reply-when-an-agent-turn-fails',
      fileName: 'keep-the-reply.mp4',
      setup: async ({ page }) => {
        await page.getByRole('button', { name: 'New Agent' }).first().click()
        await page.waitForTimeout(1500)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(900)
        await demo.type('Audit the mobile pages for layout bugs')
        await demo.pause(500)
        await demo.press('Enter')
        await page
          .getByText(/5-hour limit/)
          .first()
          .waitFor({ timeout: 60_000 })
        await demo.pause(2600)
        // Leave the conversation and come back: the reply is still there.
        await demo.click(page.getByRole('button', { name: /^Back/ }).first())
        await demo.pause(1400)
        await demo.click(page.getByText('Audit mobile pages').first())
        await page
          .getByText(/order history table/)
          .first()
          .waitFor()
        await demo.pause(2800)
      },
    })
  } finally {
    await launched.close()
  }
})
