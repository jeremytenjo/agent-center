import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox, fakeMessage, fakeThread } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

function multiSelectMailbox() {
  const { mailbox } = demoMailbox()
  const me = 'Sam Rivera <sam@example.com>'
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
          to: me,
          subject: 'Updated carrier rates',
          date: 'Mon, 14 Dec 2026 10:15:00 -0500',
          body: 'Attached the new regional parcel rates for Q1.',
        }),
      ],
    }),
    fakeThread({
      id: 'qa-signoff',
      subject: 'Checkout QA sign-off',
      messages: [
        fakeMessage({
          id: 'q1',
          threadId: 'qa-signoff',
          from: 'Devon Patel <devon@example.com>',
          to: me,
          subject: 'Checkout QA sign-off',
          date: 'Sun, 13 Dec 2026 14:40:00 -0500',
          body: 'All mobile checkout flows passed on iOS and Android.',
        }),
      ],
    }),
  )
  return { mailbox }
}

test('two-finger drag to multi-select emails on phones', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      phone: true,
      post: '2026-12-29-two-finger-drag-to-multi-select-emails-on-phones',
      fileName: 'raw-phone-email-two-finger-select.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...multiSelectMailbox() }),
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(demoThreadSubject).first().waitFor({ timeout: 20_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1300)

        // Beat 1: dispatch a two-finger touch drag across the first three inbox rows.
        const firstRow = page.getByText(demoThreadSubject).first()
        const thirdRow = page.getByText('Friday check-in').first()
        const b1 = await firstRow.boundingBox()
        const b3 = await thirdRow.boundingBox()
        if (!b1 || !b3) throw new Error('Inbox rows are not visible.')

        const session = await page.context().newCDPSession(page)
        const x1 = b1.x + 60
        const x2 = b1.x + 115
        const startY = b1.y + b1.height / 2
        const endY = b3.y + b3.height / 2
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [
            { x: x1, y: startY, id: 0 },
            { x: x2, y: startY, id: 1 },
          ],
        })
        const steps = 16
        for (let step = 1; step <= steps; step++) {
          const y = startY + ((endY - startY) * step) / steps
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [
              { x: x1, y, id: 0 },
              { x: x2, y, id: 1 },
            ],
          })
          await page.waitForTimeout(35)
        }
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        })
        await session.detach()

        await page.getByText(/3 selected/).waitFor({ timeout: 10_000 })
        await demo.pause(1700)

        // Beat 2: tap a 4th row to toggle it into the selection.
        await demo.click(page.getByText('Updated carrier rates').first())
        await demo.pause(1400)

        // Beat 3: archive all selected threads from the floating action bar.
        await demo.click(page.getByRole('button', { name: 'Archive selected' }))
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
