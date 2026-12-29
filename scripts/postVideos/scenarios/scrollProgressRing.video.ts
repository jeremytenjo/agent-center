import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const LONG_REPLY_1 = [
  'Here is the breakdown of the storefront checkout flow across desktop and mobile:',
  '',
  '1. **Cart drawer**: Reads persisted items from local storage and reconciles quantities against live inventory before opening.',
  '2. **Shipping step**: Validates postal codes for US, Canada, and EU formats and caches the last selected delivery speed.',
  '3. **Promo codes**: Applies percentage and fixed-amount discounts and recalculates tax before showing the final total.',
  '4. **Order summary**: Locks the line-item snapshot while the payment intent is confirmed so background price edits cannot drift the total.',
  '5. **Confirmation screen**: Writes the receipt id to session storage so refreshing the page still renders the order details cleanly.',
].join('\n')

const LONG_REPLY_2 = [
  'Checked the edge cases for slow connections and retries:',
  '',
  '- **Duplicate clicks**: The submit button enters a pending state immediately and ignores repeated Enter presses.',
  '- **Expired cart**: If a product sells out mid-checkout, the drawer highlights the affected row instead of clearing the whole cart.',
  '- **Session timeout**: Refreshing an expired token preserves the form fields so the shopper never has to retype their address.',
  '- **Mobile keyboard**: Focusing the promo code field scrolls the apply button into view above the virtual keyboard.',
  '- **Error recovery**: Network timeouts show a single inline retry action without losing the selected shipping method.',
].join('\n')

const LONG_REPLY_3 = [
  'Added regression tests covering every step:',
  '',
  '- Unit tests for cart merge when a guest signs in with items already in their account.',
  '- Component tests for invalid promo codes, expired coupons, and free-shipping thresholds.',
  '- End-to-end checkout walkthroughs on both 1280px desktop and 390px mobile viewports.',
  '',
  'All 24 checkout tests are passing cleanly.',
].join('\n')

test('scroll progress ring on the jump-to-bottom button', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'Walk through the checkout',
        title: 'Audit storefront checkout',
        reply: LONG_REPLY_1,
      },
      { match: 'Check slow connections', reply: LONG_REPLY_2 },
      { match: 'Add regression tests', reply: LONG_REPLY_3 },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-scroll-progress-ring-in-chat',
      fileName: 'raw-scroll-progress-ring.mp4',
      setup: async ({ page }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        const back = rail.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await newAgent.click()

        const send = async (prompt: string, waitFor: RegExp) => {
          const composer = rail.getByRole('textbox', {
            name: /^Message (a new|this) agent/,
          })
          await composer.fill(prompt)
          await composer.press('Enter')
          await page.getByText(waitFor).first().waitFor({ timeout: 30_000 })
          await page.waitForTimeout(300)
        }
        await send('Walk through the checkout flow', /Confirmation screen/)
        await send('Check slow connections and retries', /Error recovery/)
        await send('Add regression tests for checkout', /All 24 checkout tests/)
        await page.waitForTimeout(500)
      },
      scenario: async ({ page, demo }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        // Find the scrollable thread container inside the rail.
        const scrollToFraction = async (fraction: number) => {
          await rail.evaluate((el, frac) => {
            const scrollers = Array.from(el.querySelectorAll<HTMLElement>('*')).filter(
              (node) => node.scrollHeight > node.clientHeight + 80,
            )
            const target = scrollers.sort(
              (a, b) =>
                b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight),
            )[0]
            if (target) {
              target.scrollTop = Math.round(
                (target.scrollHeight - target.clientHeight) * frac,
              )
            }
          }, fraction)
        }

        // Beat 1: scroll to top so the jump-to-bottom button appears with an empty ring.
        await scrollToFraction(0)
        const jumpBtn = rail.getByRole('button', { name: 'Scroll to latest message' })
        await jumpBtn.waitFor({ timeout: 10_000 })
        await demo.moveTo(jumpBtn, { x: -40, y: 0 })
        await demo.pause(1500)

        // Beat 2: scroll down smoothly in small steps so the ring fills clockwise.
        for (const frac of [0.18, 0.34, 0.5, 0.66, 0.78]) {
          await scrollToFraction(frac)
          await demo.pause(650)
        }
        await demo.pause(800)

        // Beat 3: click the button to jump straight to the latest message.
        await demo.click(jumpBtn)
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
