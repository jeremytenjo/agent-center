import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const RELEASE_NOTES_TEXT = [
  '# Storefront Release Notes (Fictional)',
  '',
  '- Added express checkout with Apple Pay and saved addresses',
  '- Updated shipping estimator for international postal codes',
  '- Fixed promo code rounding on split-shipment orders',
].join('\n')

test('a clearer download button for attachments', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'smoke tests',
        title: 'Storefront smoke tests',
        tools: [
          {
            name: 'Bash',
            input: { command: 'npm run test:smoke' },
            result: 'All 18 storefront smoke tests passed.',
            beforeMs: 1000,
            afterMs: 18_000,
          },
        ],
        reply: 'Finished running the storefront smoke tests — all 18 passed.',
      },
      {
        match: 'release notes',
        reply: 'Reviewed the release notes and everything matches the shipped changes.',
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-24-attachment-dialog-download-button',
      fileName: 'raw-attachment-dialog-download-button.mp4',
      setup: async ({ page }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        const back = rail.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await newAgent.click()

        // Start a busy turn so the next message with an attachment is queued.
        const composer = rail.getByRole('textbox', {
          name: /^Message (a new|this) agent/,
        })
        await composer.waitFor({ timeout: 15_000 })
        await composer.fill('Run the storefront smoke tests')
        await composer.press('Enter')

        // Wait briefly for the conversation to open and show the agent working.
        await page.waitForTimeout(1400)

        // Attach a fictional markdown file and queue a follow-up message.
        await rail
          .locator('input[type="file"]')
          .first()
          .setInputFiles({
            name: 'storefront-release-notes.md',
            mimeType: 'text/markdown',
            buffer: Buffer.from(RELEASE_NOTES_TEXT, 'utf8'),
          })
        const followUp = rail.getByRole('textbox', {
          name: /^Message (a new|this) agent/,
        })
        await followUp.waitFor({ timeout: 15_000 })
        await followUp.fill('Also check these release notes once the tests finish')
        await followUp.press('Enter')

        await page
          .getByRole('button', { name: 'Open attachment storefront-release-notes.md' })
          .waitFor({ timeout: 15_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1300)

        // Beat 1: click the queued message attachment thumbnail to open the preview dialog.
        const thumb = page.getByRole('button', {
          name: 'Open attachment storefront-release-notes.md',
        })
        await demo.click(thumb)
        const dialog = page.getByRole('dialog')
        await dialog.waitFor({ timeout: 10_000 })
        const downloadBtn = dialog.getByRole('link', { name: 'Download' }).first()
        await downloadBtn.waitFor({ timeout: 10_000 })
        await demo.pause(1400)

        // Beat 2: move to the outlined Download button pinned to the right of the file row.
        await demo.moveTo(downloadBtn)
        await demo.pause(2400)

        // Beat 3: close the dialog cleanly.
        await demo.click(dialog.getByRole('button', { name: /Close/i }).first())
        await demo.pause(1400)
      },
    })
  } finally {
    await launched.close()
  }
})
