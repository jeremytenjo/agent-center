import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'

test('this week in Agent Center', async () => {
  const { launched } = await launchDemoApp({
    files: {
      'hq/launch-plan.md':
        '---\ntitle: Launch plan\n---\n\n# Launch plan\n\n- Ship guest checkout on Friday at noon\n- Retake the section 3 screenshots\n- Point the release links at production\n',
    },
  })
  try {
    await fakeMailbox({ page: launched.window, ...demoMailbox() })
    const projectHash = new URL(launched.window.url()).hash
    await recordPostVideo({
      launched,
      post: '2026-12-19-what-i-shipped-this-week-in-agent-center',
      fileName: 'weekly-agent-center.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          window.location.hash = '#/personal-assistant/jobs'
        })
        await page.getByText('Daily standup').first().waitFor()
      },
      scenario: async ({ page, demo }) => {
        const go = (hash: string) =>
          page.evaluate((to) => {
            window.location.hash = to
          }, hash)
        await demo.pause(1200)
        await demo.moveTo(page.getByText('Daily standup').first())
        await demo.pause(1800)
        await demo.click(page.getByRole('tab', { name: 'Email', exact: true }))
        await page.getByText(demoThreadSubject).first().waitFor()
        await demo.pause(800)
        await demo.click(page.getByText(demoThreadSubject).first())
        await page
          .getByText('Fixed both links. Are we good to ship at noon?')
          .last()
          .waitFor()
        await demo.pause(2500)
        await go(projectHash || '#/')
        await demo.pause(1500)
        await demo.click(page.getByText('HQ', { exact: true }).first())
        await demo.pause(1200)
        await page
          .getByText('Launch plan')
          .first()
          .click()
          .catch(() => undefined)
        await demo.pause(2200)
        await go('#/agent-center/settings/browser')
        await page.getByRole('combobox', { name: 'Browser profile' }).waitFor()
        await demo.pause(800)
        await demo.moveTo(page.getByRole('combobox', { name: 'Browser profile' }))
        await demo.pause(2200)
      },
    })
  } finally {
    await launched.close()
  }
})
