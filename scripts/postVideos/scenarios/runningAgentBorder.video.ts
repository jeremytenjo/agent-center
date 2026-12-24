import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('circling border for running agents', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'size guide',
        title: 'Add size guide modal to product pages',
        reply: 'Added the size guide modal with chest and sleeve measurements.',
      },
      {
        match: 'promo code',
        title: 'Fix promo code input on mobile',
        reply: 'Fixed the promo code field width at 375px so it stays inside the card.',
      },
      {
        match: 'shipping banner',
        title: 'Update shipping banner copy',
        reply: 'Updated the header banner to show free shipping over $75.',
      },
      {
        match: 'checkout flow',
        title: 'Audit checkout flow for edge cases',
        // Eight chunks keep the agent running for ~7s so the 3s border loop
        // completes more than two full turns while the sidebar list is visible.
        chunks: [
          'Checking the cart state when an item goes out of stock mid-checkout.',
          'Verifying address validation on international postal codes.',
          'Testing empty promo codes and expired discount links.',
          'Checking retry behavior when the payment form times out.',
          'Reviewing order totals when shipping changes after login.',
          'Confirming the confirmation page survives a browser refresh.',
          'Summarizing the edge cases found across cart and checkout.',
          'Finished the audit: found two validation edge cases and one retry bug.',
        ],
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-24-circling-border-for-running-agents',
      fileName: 'running-agent-border.mp4',
      setup: async ({ page }) => {
        // Seed three finished fictional conversations so the sidebar looks lived-in.
        const seed = async (prompt: string, waitFor: RegExp) => {
          await page.getByRole('button', { name: 'New Agent' }).first().click()
          await page.waitForTimeout(600)
          await page.keyboard.type(prompt)
          await page.keyboard.press('Enter')
          await page.getByText(waitFor).first().waitFor({ timeout: 60_000 })
          await page.waitForTimeout(400)
          await page.getByRole('button', { name: /^Back/ }).first().click()
          await page.waitForTimeout(400)
        }
        await seed('Add a size guide modal to the product pages', /sleeve measurements/)
        await seed('Fix the promo code input on mobile', /stays inside the card/)
        await seed('Update the shipping banner copy', /free shipping over/)
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(900)
        await demo.click(page.getByRole('button', { name: 'New Agent' }).first())
        await demo.pause(500)
        await demo.type('Audit the checkout flow for edge cases')
        await demo.pause(400)
        await demo.press('Enter')
        await demo.pause(500)
        // Return to the sidebar list while the agent is still running so the
        // circling border is front and center against the idle rows.
        await demo.click(page.getByRole('button', { name: /^Back/ }).first())
        // Move the cursor near the running card without covering its edge.
        const runningCard = page.getByText(/Audit.*checkout/i).first()
        await runningCard.waitFor({ timeout: 30_000 })
        await demo.moveTo(runningCard, { x: 180, y: 24 })
        // Let the border complete two+ full rotations and then finish cleanly.
        await demo.pause(9500)
      },
    })
  } finally {
    await launched.close()
  }
})
