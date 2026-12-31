import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('mark HQ pages as important', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'hq/launch-decisions.md': [
        '---',
        'title: Launch decisions',
        '---',
        '',
        '## Checkout rollout',
        '',
        '- Ship express checkout to 25% of storefront traffic first.',
        '- Keep promo code `SPRING15` active through the weekend.',
        '- Monitor payment intent errors for 48 hours before full rollout.',
        '',
      ].join('\n'),
      'hq/shipping-rates.md': [
        '---',
        'title: Shipping rates',
        '---',
        '',
        'Reference table for standard and express storefront shipping tiers.',
        '',
      ].join('\n'),
      'hq/checklists/release-checklist.md': [
        '---',
        'title: Release checklist',
        '---',
        '',
        '- Verify cart totals with promo codes.',
        '- Confirm order confirmation emails render in dark mode.',
        '- Publish storefront changelog update.',
        '',
      ].join('\n'),
    },
  })
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-24-important-hq-pages',
      fileName: 'raw-important-hq-pages.mp4',
      setup: async ({ page }) => {
        await page.getByRole('tab', { name: /^HQ/ }).click()

        const launchDecisions = page
          .getByRole('button', { name: /Launch decisions/ })
          .first()
        await launchDecisions.waitFor({ timeout: 20_000 })
        await launchDecisions.click()

        const checklistsFolder = page.getByRole('button', { name: /checklists/i }).first()
        await checklistsFolder.waitFor({ timeout: 10_000 })
        if ((await checklistsFolder.getAttribute('aria-expanded')) === 'false') {
          await checklistsFolder.click()
        }

        const releaseChecklist = page
          .getByRole('button', { name: /Release checklist/ })
          .first()
        await releaseChecklist.waitFor({ timeout: 10_000 })
        await page.waitForTimeout(800)
      },
      scenario: async ({ page, demo }) => {
        const launchDecisions = page
          .getByRole('button', { name: /Launch decisions/ })
          .first()
        const releaseChecklist = page
          .getByRole('button', { name: /Release checklist/ })
          .first()

        await demo.pause(1100)

        // Beat 1: right-click a top-level HQ page and mark it as important.
        await demo.moveTo(launchDecisions)
        await demo.pause(300)
        await launchDecisions.click({ button: 'right' })
        const markImportant = page
          .getByRole('menuitem', { name: 'Mark as important' })
          .first()
        await markImportant.waitFor({ timeout: 10_000 })
        await demo.pause(900)
        await demo.click(markImportant)
        await page.getByRole('tab', { name: /HQ\s*1/ }).waitFor({ timeout: 10_000 })
        await demo.pause(1400)

        // Beat 2: mark a nested page inside a folder as important so the HQ tab badge counts both.
        await demo.moveTo(releaseChecklist)
        await demo.pause(300)
        await releaseChecklist.click({ button: 'right' })
        await markImportant.waitFor({ timeout: 10_000 })
        await demo.pause(900)
        await demo.click(markImportant)
        await page.getByRole('tab', { name: /HQ\s*2/ }).waitFor({ timeout: 10_000 })
        await demo.pause(1500)

        // Beat 3: right-click the first page again and remove important to clear its star and decrement the badge.
        await demo.moveTo(launchDecisions)
        await demo.pause(300)
        await launchDecisions.click({ button: 'right' })
        const removeImportant = page
          .getByRole('menuitem', { name: 'Remove important' })
          .first()
        await removeImportant.waitFor({ timeout: 10_000 })
        await demo.pause(900)
        await demo.click(removeImportant)
        await page.getByRole('tab', { name: /HQ\s*1/ }).waitFor({ timeout: 10_000 })
        await demo.pause(1600)
      },
    })
  } finally {
    await launched.close()
  }
})
