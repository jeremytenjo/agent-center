import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

const CHECKLIST_TEXT = [
  'Storefront Release Checklist (Fictional)',
  '========================================',
  '',
  '1. Verify one-page checkout totals with promo code SPRING15',
  '2. Confirm shipping estimate updates when postal code changes',
  '3. Smoke test order confirmation email template',
  '4. Publish release notes to storefront changelog',
].join('\n')

test('preview chat file attachments in a dialog on desktop', async () => {
  const { launched } = await launchDemoApp({
    replies: [
      {
        match: 'release checklist',
        title: 'Release checklist review',
        reply:
          'Got the checklist. I will verify the promo code totals and shipping estimate next.',
      },
    ],
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-preview-chat-file-attachments-on-desktop',
      fileName: 'raw-chat-attachment-dialog-desktop.mp4',
      setup: async ({ page }) => {
        const rail = page.getByRole('complementary', { name: 'Agent conversations' })
        const back = rail.getByRole('button', { name: 'Back to agent conversations' })
        const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
        await back.or(newAgent).first().waitFor({ timeout: 30_000 })
        if (await back.isVisible()) await back.click()
        await newAgent.click()

        // Attach a fictional plain-text checklist file and send the message.
        await rail
          .locator('input[type="file"]')
          .first()
          .setInputFiles({
            name: 'release-checklist.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from(CHECKLIST_TEXT, 'utf8'),
          })
        const composer = rail.getByRole('textbox', {
          name: /^Message (a new|this) agent/,
        })
        await composer.waitFor({ timeout: 15_000 })
        await composer.fill('Can you check this release checklist?')
        await composer.press('Enter')
        await page
          .getByRole('button', { name: 'Open attachment release-checklist.txt' })
          .waitFor({ timeout: 30_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1500)

        // Beat 1: click the attached text file chip to open the in-app preview dialog.
        const attachment = page.getByRole('button', {
          name: 'Open attachment release-checklist.txt',
        })
        await demo.click(attachment)
        const dialog = page.getByRole('dialog')
        await dialog.waitFor({ timeout: 10_000 })
        await page.getByText(/Storefront Release Checklist/).waitFor({ timeout: 10_000 })
        await demo.pause(2800)

        // Beat 2: close the dialog to return cleanly to the thread.
        await demo.click(dialog.getByRole('button', { name: /Close/i }).first())
        await demo.pause(1600)
      },
    })
  } finally {
    await launched.close()
  }
})
