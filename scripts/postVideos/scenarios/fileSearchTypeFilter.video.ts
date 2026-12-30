import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('filter file search by file type', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'src/checkout/checkoutFlow.ts':
        'export function startCheckout() {\n  return { step: "shipping" }\n}\n',
      'src/checkout/checkoutTotals.ts':
        'export function calculateCheckoutTotal(subtotal: number, tax: number) {\n  return subtotal + tax\n}\n',
      'src/checkout/CheckoutForm.tsx':
        'export function CheckoutForm() {\n  return null\n}\n',
      'docs/checkout-guide.md':
        '# Checkout guide\n\nOne-page storefront checkout with saved addresses.\n',
      'docs/checkout-promo.md':
        '# Checkout promo codes\n\nApply discount codes before shipping calculation.\n',
      'config/checkout.json': '{\n  "currency": "USD",\n  "express": true\n}\n',
      'styles/checkout.css': '.checkout-card { padding: 16px; }\n',
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-filter-file-search-by-file-type',
      fileName: 'raw-file-search-type-filter.mp4',
      setup: async ({ page }) => {
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1100)

        // Beat 1: press Cmd+P and type "checkout" so extension chips appear with counts.
        await demo.press('Meta+p')
        const search = page.getByRole('combobox', { name: 'Search files' })
        await search.waitFor({ timeout: 10_000 })
        await demo.type('checkout')
        const types = page.getByRole('group', { name: 'File types' })
        await types.waitFor({ timeout: 10_000 })
        await demo.pause(1700)

        // Beat 2: click the .md chip to narrow to markdown docs.
        await demo.click(types.getByRole('button', { name: /^\.md / }).first())
        await demo.pause(1600)

        // Beat 3: click the .ts chip and press Enter immediately (focus stayed in search).
        await demo.click(types.getByRole('button', { name: /^\.ts / }).first())
        await demo.pause(1400)
        await demo.press('Enter')
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
