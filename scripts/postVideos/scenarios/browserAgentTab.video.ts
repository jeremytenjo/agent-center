import { test } from '@playwright/test'

import { startDemoStorefront } from '../utils/demoStorefront/demoStorefront'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('see which browser tab an agent is using', async () => {
  const storefront = await startDemoStorefront()
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'checkout flow',
        title: 'Test the checkout flow',
        browser: [
          { action: 'open_tab', url: `${storefront.url}/`, afterMs: 1800 },
          {
            action: 'navigate',
            url: `${storefront.url}/products/linen-shirt`,
            afterMs: 1800,
          },
          { action: 'navigate', url: `${storefront.url}/cart`, afterMs: 1800 },
          { action: 'navigate', url: `${storefront.url}/checkout`, afterMs: 1500 },
        ],
        chunks: [
          'Went through the storefront from the home page to checkout.',
          'Adding the linen shirt and opening the cart both work, and checkout loads with the item and total.',
        ],
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-22-see-which-browser-tab-an-agent-is-using',
      fileName: 'browser-agent-tab.mp4',
      nativeViews: true,
      setup: async ({ page }) => {
        await page.getByRole('button', { name: 'New Agent' }).first().click()
        await page.waitForTimeout(1500)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(900)
        await demo.type('Test the checkout flow in the browser')
        await demo.pause(500)
        await demo.press('Enter')
        // Point at the agent's tab as it opens, to draw the eye to its border.
        const agentTab = page.getByText(/Storefront$/).first()
        await agentTab.waitFor({ timeout: 30_000 })
        await demo.pause(600)
        await demo.moveTo(agentTab, { x: 60, y: 34 })
        await page
          .getByText(/checkout loads with the item/)
          .first()
          .waitFor({ timeout: 60_000 })
        // The border fades six seconds after the agent's last action.
        await demo.pause(7000)
      },
    })
  } finally {
    await launched.close()
    storefront.server.close()
  }
})
