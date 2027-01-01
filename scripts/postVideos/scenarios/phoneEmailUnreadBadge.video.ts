import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox, fakeMessage, fakeThread } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

function twoUnreadMailbox() {
  const { mailbox } = demoMailbox()
  mailbox.work.threads.push(
    fakeThread({
      id: 'shipping-rates',
      subject: 'Updated carrier rates',
      unread: true,
      messages: [
        fakeMessage({
          id: 's1',
          threadId: 'shipping-rates',
          from: 'Taylor Brooks <taylor@example.com>',
          to: 'Sam Rivera <sam@example.com>',
          subject: 'Updated carrier rates',
          date: 'Mon, 14 Dec 2026 10:15:00 -0500',
          body: 'Attached the new regional parcel rates for Q1.',
        }),
      ],
    }),
  )
  return { mailbox }
}

test('unread badge on the phone Email tab', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      phone: true,
      post: '2026-12-31-unread-badge-on-phone-email-tab',
      fileName: 'raw-phone-email-unread-badge.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...twoUnreadMailbox() }),
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/projects'
        })
        const nav = page.getByRole('navigation', { name: 'Main navigation' })
        await nav.getByLabel(/unread/).waitFor({ timeout: 20_000 })
        await page.waitForTimeout(1200)
      },
      scenario: async ({ page, demo }) => {
        const nav = page.getByRole('navigation', { name: 'Main navigation' })
        // Beat 1: show the "2" unread badge on the bottom Email tab.
        await demo.pause(1500)

        // Beat 2: tap Email to open the inbox.
        await demo.click(nav.getByRole('link', { name: /Email/ }))
        await page.getByText(demoThreadSubject).first().waitFor({ timeout: 15_000 })
        await demo.pause(1200)

        // Beat 3: open an unread thread, then go back to see the badge drop from 2 to 1.
        await demo.click(page.getByText(demoThreadSubject).first())
        await demo.pause(1400)
        const back = page.getByRole('button', { name: 'Back' }).first()
        await demo.click(back)
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
