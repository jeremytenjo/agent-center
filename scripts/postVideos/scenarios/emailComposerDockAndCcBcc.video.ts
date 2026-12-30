import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('docked email composer on desktop with Cc and Bcc', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-docked-desktop-and-full-screen-phone-email-composer',
      fileName: 'raw-email-composer-dock-cc-bcc.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...demoMailbox() }),
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(demoThreadSubject).first().waitFor({ timeout: 20_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1200)

        // Beat 1: open Compose — docks to the bottom right without blocking the inbox.
        await demo.click(page.getByLabel('Compose email'))
        await page.getByPlaceholder('Subject').waitFor({ timeout: 10_000 })
        await demo.pause(1200)

        // Beat 2: click another thread in the inbox behind the composer — it stays open.
        await demo.click(page.getByText('Sketches for review').first())
        await demo.pause(1400)

        // Beat 3: fill To, open Cc and Bcc toggles inside To, and type Subject + body.
        const toInput = page.getByLabel('To', { exact: true }).first()
        await demo.click(toInput)
        await demo.type('morgan@example.com')
        await demo.click(page.getByRole('button', { name: 'Add Cc', exact: true }))
        const ccInput = page.getByLabel('Cc', { exact: true }).first()
        await demo.click(ccInput)
        await demo.type('riley@example.com')
        await demo.click(page.getByRole('button', { name: 'Add Bcc', exact: true }))
        await demo.pause(600)
        await demo.click(page.getByPlaceholder('Subject'))
        await demo.type('Friday release sign-off')
        await demo.click(page.getByLabel('Message body'))
        await demo.type('Sharing the final checklist before noon.')
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
