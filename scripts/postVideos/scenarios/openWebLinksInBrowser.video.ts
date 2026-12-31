import { test } from '@playwright/test'

import { startDemoStorefront } from '../utils/demoStorefront/demoStorefront'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('open web links in the Agent Center browser', async () => {
  const storefront = await startDemoStorefront()
  const checkoutUrl = `${storefront.url}/checkout`
  const productUrl = `${storefront.url}/products/linen-shirt`

  const { launched } = await launchDemoApp({
    files: {
      'hq/release-checklist.md': [
        '---',
        'title: Release checklist',
        '---',
        '',
        'Verify the storefront pages before tagging v1.4:',
        '',
        `- [Linen shirt product page](${productUrl})`,
        `- [Express checkout](${checkoutUrl})`,
        '',
        'Confirm shipping totals and promo codes apply cleanly.',
        '',
      ].join('\n'),
    },
    replies: [
      {
        match: 'checkout page',
        title: 'Verify express checkout',
        reply: [
          'Checked the express checkout flow and verified the shipping summary.',
          '',
          `Review it here: [Express checkout](${checkoutUrl})`,
        ].join('\n'),
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-24-opening-web-links-in-the-agent-center-browser',
      fileName: 'raw-open-web-links.mp4',
      nativeViews: true,
      setup: async ({ page }) => {
        await page.getByRole('button', { name: 'New Agent' }).first().click()
        await page.waitForTimeout(800)
        await page.keyboard.type('Check the express checkout page and share the link')
        await page.keyboard.press('Enter')
        await page
          .locator(`a[href="${checkoutUrl}"]`)
          .first()
          .waitFor({ timeout: 60_000 })
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1100)

        // Beat 1: click a plain web link inside an agent message — opens in the Agent Center browser.
        const chatLink = page.locator(`a[href="${checkoutUrl}"]`).first()
        await demo.moveTo(chatLink)
        await demo.pause(400)
        await demo.click(chatLink)
        await page
          .getByText(/Checkout · Storefront/)
          .first()
          .waitFor({ timeout: 20_000 })
        await demo.pause(2400)

        // Beat 2: switch to HQ and open the release checklist note with a product link.
        const hqTab = page.getByRole('tab', { name: 'HQ', exact: true }).first()
        await demo.click(hqTab)
        const noteItem = page.getByText('Release checklist', { exact: true }).first()
        await noteItem.waitFor({ timeout: 15_000 })
        await demo.click(noteItem)
        const productLink = page.locator(`a[href="${productUrl}"]`).first()
        await productLink.waitFor({ timeout: 15_000 })
        await demo.pause(900)

        // Beat 3: click the link in the HQ note — opens a new tab inside the built-in browser.
        await demo.moveTo(productLink)
        await demo.pause(400)
        await demo.click(productLink)
        await page
          .getByText(/Linen shirt · Storefront/)
          .first()
          .waitFor({ timeout: 20_000 })
        await demo.pause(2400)
      },
    })
  } finally {
    await launched.close()
    storefront.server.close()
  }
})
