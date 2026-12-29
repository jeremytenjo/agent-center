import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const OPTIONS_REPLY = [
  'How should we handle guest cart persistence in the storefront?',
  '',
  '- [1] (Recommended) Keep cart items in local storage and sync on sign-in',
  '- [2] Store guest carts in a short-lived cookie on the server',
  '- [3] Prompt shoppers to sign in before saving items for later',
].join('\n')

test('interactive option checklists in agent chat', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'guest cart',
        title: 'Plan guest cart persistence',
        reply: OPTIONS_REPLY,
      },
      {
        match: 'Keep cart items in local storage',
        reply:
          'Got it — I will persist guest carts in local storage, merge them on sign-in, and keep the checkout tests passing.',
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-28-interactive-option-checklists-in-chat',
      fileName: 'raw-interactive-option-checklists.mp4',
      setup: async ({ page }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        const back = rail.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await newAgent.click()
        const composer = rail.getByRole('textbox', {
          name: /^Message (a new|this) agent/,
        })
        await composer.waitFor({ timeout: 15_000 })
        await composer.fill('How should we handle guest cart persistence?')
        await composer.press('Enter')
        await page.locator('[data-message-options-card]').first().waitFor({
          timeout: 60_000,
        })
        await page.waitForTimeout(600)
      },
      scenario: async ({ page, demo }) => {
        const card = page.locator('[data-message-options-card]').first()
        await demo.pause(1400)

        // Beat 1: select the recommended option.
        const option1 = card.getByText(/Keep cart items in local storage/).first()
        await demo.click(option1)
        await demo.pause(1400)

        // Beat 2: toggle Other and add a custom note.
        const other = card.getByText('Other', { exact: true }).first()
        await demo.click(other)
        const otherInput = card.getByRole('textbox', { name: 'Other option' })
        await otherInput.waitFor({ timeout: 5000 })
        await demo.pause(350)
        await demo.type('Keep checkout tests passing')
        await demo.pause(1200)

        // Beat 3: submit with Continue and show the structured reply + response.
        const continueButton = card.getByRole('button', { name: /Continue/ })
        await demo.click(continueButton)
        await page
          .getByText(/merge them on sign-in/)
          .first()
          .waitFor({ timeout: 30_000 })
        await demo.pause(2600)
      },
    })
  } finally {
    await launched.close()
  }
})
