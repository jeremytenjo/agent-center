import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
import { stageNotifications } from '../utils/stageNotifications/stageNotifications'

test('shared browser profiles and email notifications', async () => {
  const { launched } = await launchDemoApp()
  try {
    await fakeMailbox({ page: launched.window, ...demoMailbox() })
    const minutesAgo = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000).toISOString()
    await stageNotifications({
      app: launched.app,
      notifications: [
        {
          id: 'email:work:launch-checklist',
          kind: 'email',
          featureId: '',
          title: demoThreadSubject,
          body: 'Morgan Lee — Fixed both links. Are we good to ship at noon?',
          dedupeKey: 'email:work:launch-checklist',
          createdAt: minutesAgo(2),
          emailAccountId: 'work',
          emailThreadId: 'launch-checklist',
          projectName: 'Sam Rivera',
        },
        {
          id: 'merge:checkout',
          kind: 'merge-review',
          featureId: 'checkout',
          title: 'Guest checkout is ready to merge',
          body: 'Its verified work is waiting for your approval.',
          dedupeKey: 'merge:checkout',
          createdAt: minutesAgo(18),
          projectName: 'storefront',
        },
      ],
    })
    await recordPostVideo({
      launched,
      post: '2026-12-19-shared-browser-profiles-and-email-notifications',
      fileName: 'shared-browser-profiles-email-notifications.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          window.location.hash = '#/agent-center/settings/browser'
        })
        await page.getByRole('combobox', { name: 'Browser profile' }).waitFor()
      },
      scenario: async ({ page, demo }) => {
        await demo.pause(1500)
        await demo.moveTo(page.getByRole('combobox', { name: 'Browser profile' }))
        await demo.pause(1200)
        await demo.click(page.getByRole('button', { name: 'New profile' }))
        const dialog = page.getByRole('dialog', { name: 'New browser profile' })
        await demo.click(dialog.getByRole('textbox', { name: 'Profile name' }))
        await demo.type('Work')
        await demo.pause(500)
        await demo.click(dialog.getByRole('button', { name: 'Create & switch' }))
        await page.getByText('This project uses the "Work" profile.').waitFor()
        await demo.pause(2000)
        await demo.click(
          page.getByRole('button', { name: /^Open notifications/ }).first(),
        )
        await demo.pause(1800)
        await demo.click(
          page
            .getByRole('dialog', { name: 'Notifications' })
            .getByRole('button', { name: new RegExp(`^${demoThreadSubject}`) }),
        )
        await page
          .getByText('Fixed both links. Are we good to ship at noon?')
          .last()
          .waitFor()
        await demo.pause(3000)
      },
    })
  } finally {
    await launched.close()
  }
})
