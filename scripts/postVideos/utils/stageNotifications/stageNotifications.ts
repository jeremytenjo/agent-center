import type { ElectronApplication } from '@playwright/test'

import type { NotificationItem } from '../../../../src/app/shells/NotificationPopover/notificationSources/notificationSources'
import { stageIpcResponses } from '../stageIpcResponses/stageIpcResponses'

/**
 * Fills the title bar bell with fictional notifications. Reading and archiving
 * them succeed without touching a store, so the bell keeps its staged list, and
 * opening one opens it in the recorded window (the app would otherwise open an
 * email in the global window, which the recording does not capture).
 */
export async function stageNotifications(props: {
  app: ElectronApplication
  notifications: NotificationItem[]
}): Promise<void> {
  await stageIpcResponses({
    app: props.app,
    responses: {
      'notifications:list': {
        notifications: props.notifications,
        unreadCount: props.notifications.filter((item) => !item.readAt).length,
        errors: [],
      },
      'notifications:read': undefined,
      'notifications:archive': undefined,
    },
  })
  await props.app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('notifications:open')
    ipcMain.handle('notifications:open', (event, item) => {
      event.sender.send('notifications:open', item)
      return { opened: true }
    })
  })
}
