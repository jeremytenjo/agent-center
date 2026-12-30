import { test } from '@playwright/test'

import type { FakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { fakeMailbox, fakeMessage, fakeThread } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

function darkModeMailbox(): { mailbox: FakeMailbox } {
  const me = 'Sam Rivera <sam@example.com>'
  const plainMsg = fakeMessage({
    id: 'dm-1',
    threadId: 'plain-update',
    from: 'Morgan Lee <morgan@example.com>',
    to: me,
    subject: 'Quick note on Friday release',
    date: 'Tue, 29 Dec 2026 10:15:00 -0500',
    body: [
      'Hey Sam,',
      '',
      'The staging build is green and all 24 checkout checks passed. Ready to flip the flag whenever you are.',
      '',
      '— Morgan',
    ].join('\n'),
  })

  const brandedMsg = fakeMessage({
    id: 'dm-2',
    threadId: 'branded-digest',
    from: 'Northstar Weekly <digest@example.com>',
    to: me,
    subject: 'Northstar Weekly: December Design Digest',
    date: 'Tue, 29 Dec 2026 08:30:00 -0500',
    body: 'Northstar Weekly — Top picks for December.',
  })
  brandedMsg.html =
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;font-family:system-ui,sans-serif;">' +
    '<tr><td style="background:#1e3a8a;color:#ffffff;padding:24px 28px;border-radius:8px 8px 0 0;">' +
    '<div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">Northstar Weekly</div>' +
    '<div style="font-size:22px;font-weight:700;margin-top:6px;">December Design Digest</div>' +
    '</td></tr>' +
    '<tr><td style="background:#ffffff;color:#0f172a;padding:24px 28px;border:1px solid #e2e8f0;">' +
    '<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Three layout patterns that hold up across desktop and mobile without extra breakpoints.</p>' +
    '<a href="https://example.com" style="display:inline-block;background:#2563eb;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600;">Read the issue</a>' +
    '</td></tr></table>'

  return {
    mailbox: {
      work: {
        account: {
          id: 'work',
          label: 'Sam Rivera',
          email: 'sam@example.com',
          mode: 'oauth',
          connectedAt: '2026-12-01T10:00:00.000Z',
        },
        threads: [
          fakeThread({
            id: 'plain-update',
            subject: 'Quick note on Friday release',
            unread: true,
            messages: [plainMsg],
          }),
          fakeThread({
            id: 'branded-digest',
            subject: 'Northstar Weekly: December Design Digest',
            messages: [brandedMsg],
          }),
        ],
      },
    },
  }
}

test('dark mode for plain emails alongside branded HTML', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      post: '2026-12-29-dark-mode-for-plain-emails',
      fileName: 'raw-email-dark-mode-plain.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...darkModeMailbox() }),
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page
          .getByText('Quick note on Friday release')
          .first()
          .waitFor({ timeout: 20_000 })
        await page.waitForTimeout(700)
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1200)

        // Beat 1: open the plain HTML email (even with default black text & white bg) — renders in dark mode.
        await demo.click(page.getByText('Quick note on Friday release').first())
        await demo.pause(2400)

        // Beat 2: open the branded HTML newsletter — keeps its light canvas so colors stay readable.
        await demo.click(
          page.getByText('Northstar Weekly: December Design Digest').first(),
        )
        await demo.pause(2600)

        // Beat 3: click back to the plain email to contrast the two side by side.
        await demo.click(page.getByText('Quick note on Friday release').first())
        await demo.pause(1800)
      },
    })
  } finally {
    await launched.close()
  }
})
