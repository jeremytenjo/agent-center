import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('pinned tabs stay at the left of each group', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'docs/checkout.md': '# Checkout\n\nOne-page checkout flow notes.\n',
      'docs/shipping.md': '# Shipping\n\nPostal code validation rules.\n',
      'docs/promo.md': '# Promo codes\n\nDiscount calculation and tax order.\n',
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-pinned-tabs-stay-left',
      fileName: 'raw-pinned-tabs-stay-left.mp4',
      setup: async ({ page }) => {
        // Open three file tabs in the Browser dock beside Main so we have tabs
        // to pin and unpin.
        await page.evaluate(() => {
          for (const path of ['docs/checkout.md', 'docs/shipping.md', 'docs/promo.md']) {
            window.dispatchEvent(
              new CustomEvent('workspace-open-file', { detail: { path } }),
            )
          }
        })
        await page
          .getByText('promo.md', { exact: true })
          .first()
          .waitFor({ timeout: 15_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1400)

        // Beat 1: right-click promo.md on the right and click Pin tab — it
        // snaps straight to the left next to Main.
        const promoTab = page.getByText('promo.md', { exact: true }).first()
        await demo.moveTo(promoTab)
        await promoTab.click({ button: 'right' })
        const pinItem = page.getByText('Pin tab', { exact: true }).first()
        await pinItem.waitFor({ timeout: 10_000 })
        await demo.pause(800)
        await demo.click(pinItem)
        await demo.pause(1800)

        // Beat 2: right-click shipping.md and pin it too — it joins the pinned
        // tabs at the left in order.
        const shippingTab = page.getByText('shipping.md', { exact: true }).first()
        await demo.moveTo(shippingTab)
        await shippingTab.click({ button: 'right' })
        await pinItem.waitFor({ timeout: 10_000 })
        await demo.pause(800)
        await demo.click(pinItem)
        await demo.pause(2000)

        // Beat 3: unpin promo.md and watch it move back after the pinned tab.
        await demo.moveTo(promoTab)
        await promoTab.click({ button: 'right' })
        const unpinItem = page.getByText('Unpin tab', { exact: true }).first()
        await unpinItem.waitFor({ timeout: 10_000 })
        await demo.pause(700)
        await demo.click(unpinItem)
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
