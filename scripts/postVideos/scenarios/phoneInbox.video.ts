import { test } from '@playwright/test'

import { demoMailbox } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('a cleaner phone email inbox', async () => {
  const { launched } = await launchDemoApp()
  try {
    await recordPostVideo({
      launched,
      phone: true,
      post: '2026-12-19-a-cleaner-phone-email-inbox',
      fileName: 'cleaner-phone-email-inbox.mp4',
      prepare: async ({ page }) => fakeMailbox({ page, ...demoMailbox() }),
      setup: async ({ page }) => {
        await page.evaluate(() => {
          window.location.hash = '#/email/work'
        })
        await page.getByText('Launch checklist for Friday').waitFor()
      },
      scenario: async ({ page, demo }) => {
        const switcher = () => page.getByRole('button', { name: /^Sam/ }).first()
        await demo.pause(1500)
        await demo.click(switcher())
        await demo.pause(1200)
        await demo.click(page.getByRole('menuitem', { name: /personal/ }))
        await page.getByText('Climbing on Saturday', { exact: false }).first().waitFor()
        await demo.pause(2000)
        await demo.click(switcher())
        await demo.pause(900)
        await demo.click(page.getByRole('menuitem', { name: /^Sam Rivera/ }))
        await page.getByText('Launch checklist for Friday').waitFor()
        await demo.pause(1200)
        await demo.click(page.getByText('Launch checklist for Friday'))
        await page
          .getByText('Fixed both links. Are we good to ship at noon?')
          .last()
          .waitFor()
        await demo.pause(2500)
        await page.goBack()
        await page.getByText('Sketches for review').waitFor()
        await demo.pause(2000)
      },
    })
  } finally {
    await launched.close()
  }
})
