import { test } from '@playwright/test'
import { demoMailbox } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox, fakeMessage, fakeThread } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
test('ask about a receipt', async () => {
  const { launched } = await launchDemoApp()
  try {
    const subject = 'Your Northstar renewal'
    const receipt = fakeThread({
      id: 'renewal',
      subject,
      messages: [
        fakeMessage({
          id: 'receipt',
          threadId: 'renewal',
          subject,
          from: 'Northstar Billing <billing@example.com>',
          to: 'sam@example.com',
          date: 'Mon, 14 Dec 2026 10:00:00 -0500',
          body: 'Thanks for renewing your hosting plan.\n\nStorefront · December\nMonthly hosting: $24.00\nPaid December 14\n\nReceipt NS-1472',
        }),
      ],
    })
    const { mailbox } = demoMailbox()
    mailbox.work.threads.push(receipt)
    await recordPostVideo({
      launched,
      phone: true,
      post: '2026-12-19-plain-language-email-search-with-a-tool-less-agent',
      fileName: 'ask-about-a-receipt.mp4',
      prepare: async ({ page }) => {
        await fakeMailbox({ page, mailbox })
        await page.route('**/api/email/agent-search', async (route) => {
          await page.waitForTimeout(1300)
          await route.fulfill({
            json: {
              summary: 'You paid Northstar $24 for hosting on December 14.',
              queries: ['hosting receipt'],
              threads: [
                {
                  ...receipt.summary,
                  reason:
                    'The renewal email includes your December payment and receipt number.',
                },
              ],
            },
          })
        })
      },
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(subject).first().waitFor()
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1200)
        await demo.click(page.getByRole('searchbox', { name: 'Search mail' }))
        await demo.type('How much did I pay for hosting?')
        await demo.pause(1000)
        await demo.click(page.getByRole('button', { name: /Ask the agent/ }))
        await page
          .getByText(/You paid Northstar/)
          .first()
          .waitFor()
        await demo.pause(2700)
        await demo.click(page.getByText(subject).first())
        await page
          .getByText(/Receipt NS-1472/)
          .last()
          .waitFor()
        await demo.pause(2400)
        await page.goBack()
        await demo.pause(1700)
      },
    })
  } finally {
    await launched.close()
  }
})
