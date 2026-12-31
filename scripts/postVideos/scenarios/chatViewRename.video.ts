import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('Composer View is now Chat View', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'src/checkout/express.ts': [
        'const PROMO_RATES: Record<string, number> = { SPRING15: 0.15 }',
        '',
        'export function calculateExpressTotal(cart: {',
        '  subtotalCents: number',
        '  promoCode?: string',
        '}) {',
        '  const rate = cart.promoCode ? (PROMO_RATES[cart.promoCode] ?? 0) : 0',
        '  const discount = Math.round(cart.subtotalCents * rate)',
        '  return Math.max(0, cart.subtotalCents - discount)',
        '}',
        '',
      ].join('\n'),
    },
    replies: [
      {
        match: 'SPRING15',
        title: 'Fix Express checkout promo code',
        reply:
          'Found it — Express checkout skipped promo discounts when shipping was prefilled.\n\nI updated `src/checkout/express.ts` to apply discount rules before computing the total.',
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-24-renaming-composer-view-to-chat-view',
      fileName: 'raw-chat-view.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          window.dispatchEvent(
            new CustomEvent('workspace-open-file', {
              detail: { path: 'src/checkout/express.ts' },
            }),
          )
        })
        await page
          .locator('[title="src/checkout/express.ts"]')
          .first()
          .waitFor({ timeout: 15_000 })

        // Start a fictional agent conversation so Chat View has a real thread to show.
        await page.getByRole('button', { name: 'New Agent' }).first().click()
        await page.waitForTimeout(800)
        await page.keyboard.type(
          'Check why promo code SPRING15 did not apply on Express checkout',
        )
        await page.keyboard.press('Enter')
        await page
          .getByText('apply discount rules before computing the total')
          .waitFor({ timeout: 60_000 })
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1100)

        // Beat 1: open Conversation actions menu to show the "Chat View" option.
        const actionsButton = page
          .getByRole('button', { name: 'Conversation actions' })
          .first()
        await actionsButton.waitFor({ timeout: 10_000 })
        await demo.click(actionsButton)
        const chatViewItem = page
          .getByRole('menuitem', { name: 'Chat View', exact: true })
          .first()
        await chatViewItem.waitFor({ timeout: 10_000 })
        await demo.pause(1100)

        // Beat 2: switch into Chat View — collapses the window to the conversation.
        await demo.click(chatViewItem)
        const exitChatViewButton = page
          .getByRole('button', { name: 'Exit Chat View' })
          .first()
        await exitChatViewButton.waitFor({ timeout: 10_000 })
        await demo.pause(1400)

        // Beat 3: open Conversation actions in Chat View to show "Exit Chat View",
        // then exit using the title bar button.
        await demo.click(actionsButton)
        const exitMenuItem = page
          .getByRole('menuitem', { name: 'Exit Chat View', exact: true })
          .first()
        await exitMenuItem.waitFor({ timeout: 10_000 })
        await demo.pause(1100)
        await demo.click(exitMenuItem)
        await page
          .locator('[title="src/checkout/express.ts"]')
          .first()
          .waitFor({ timeout: 10_000 })
        await demo.pause(1400)
      },
    })
  } finally {
    await launched.close()
  }
})
