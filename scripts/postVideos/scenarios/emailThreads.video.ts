import { test } from '@playwright/test'

import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import {
  demoMailbox,
  demoThreadSubject as subject,
} from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('email threads as conversations', async () => {
  const { launched } = await launchDemoApp()
  try {
    await fakeMailbox({ page: launched.window, ...demoMailbox() })
    await recordPostVideo({
      launched,
      post: '2026-12-19-email-threads-that-read-like-a-conversation',
      fileName: 'email-threads-conversation-demo.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(subject).first().waitFor()
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1200)
        await demo.click(page.getByText(subject).first())
        await demo.pause(2500)
        await demo.click(page.getByText('Show quoted text').last())
        await demo.pause(2200)
        await demo.press('r')
        await demo.type('Yes, ship at noon. Thanks for fixing the links!')
        await demo.pause(600)
        await demo.press('Enter')
        await demo.pause(2500)
      },
    })
  } finally {
    await launched.close()
  }
})
