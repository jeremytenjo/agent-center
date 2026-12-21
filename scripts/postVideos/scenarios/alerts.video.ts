import { test } from '@playwright/test'

import { demoMailbox, demoThreadSubject } from '../utils/demoMailbox/demoMailbox'
import { fakeMailbox } from '../utils/fakeMailbox/fakeMailbox'
import { launchDemoApp } from '../utils/launchDemoApp/launchDemoApp'
import { recordPostVideo } from '../utils/recordPostVideo/recordPostVideo'
import { stageNotifications } from '../utils/stageNotifications/stageNotifications'

test('reading notifications', async () => {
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
    await launched.app.evaluate(({ ipcMain }) => {
      const handlers = (
        ipcMain as unknown as {
          _invokeHandlers: Map<
            string,
            () => {
              notifications: { id: string; readAt?: string }[]
              unreadCount: number
            }
          >
        }
      )._invokeHandlers
      const list = handlers.get('notifications:list')!()
      ipcMain.removeHandler('notifications:read')
      ipcMain.handle('notifications:read', (_, request) => {
        for (const item of list.notifications)
          if (
            !request.items ||
            request.items.some((i: { id: string }) => i.id === item.id)
          )
            item.readAt = new Date().toISOString()
        list.unreadCount = list.notifications.filter((item) => !item.readAt).length
      })
    })
    await recordPostVideo({
      launched,
      post: '2026-12-19-unifying-notifications-and-mobile-polish',
      fileName: 'notification-actions.mp4',
      setup: async ({ page }) => {
        await page.evaluate(() => {
          location.hash = '#/email/work'
        })
        await page.getByText(demoThreadSubject).first().waitFor()
      },
      scenario: async ({ page, demo }) => {
        const bell = () =>
          demo.click(page.getByRole('button', { name: /^Open notifications/ }).first())
        await demo.pause(1000)
        await bell()
        await demo.pause(1800)
        await demo.click(
          page
            .getByRole('dialog', { name: 'Notifications' })
            .getByRole('button', { name: /^Launch checklist/ }),
        )
        await demo.pause(2200)
        await bell()
        await demo.pause(1200)
        await demo.click(page.getByText('Read all', { exact: true }))
        await demo.pause(1600)
        await demo.click(page.getByText('Archive all', { exact: true }))
        await demo.pause(2100)
        await demo.press('Escape')
        await demo.pause(900)
      },
    })
  } finally {
    await launched.close()
  }
})
