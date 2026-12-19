import type { BrowserWindow } from 'electron'

import { PERSONAL_NOTIFICATION_SOURCE } from '../../../src/core/agents/notifications/notifications'
import type { HostNotification } from '../notificationProtocol'

type NotificationWindow = {
  window: BrowserWindow
  serverUrl?: string
}

export async function openHostNotificationTarget<
  TWindow extends NotificationWindow,
>(props: {
  item: HostNotification
  projectWindow: (projectPath: string) => TWindow | undefined
  recentWindow: () => TWindow | undefined
  focusWindow: (target: TWindow) => void
  isRegisteredProject: (projectPath: string) => boolean
  setPending: (key: string, item: HostNotification) => void
  openProjectWindow: (projectPath: string) => Promise<void>
  openProjectsWindow: () => Promise<void>
}): Promise<{ opened: true }> {
  const { item } = props
  const opensInGlobalWindow =
    item.kind === 'email' ||
    item.projectPath === PERSONAL_NOTIFICATION_SOURCE ||
    ('isPersonal' in item && item.isPersonal === true)
  if (opensInGlobalWindow) {
    const open = props.recentWindow()
    if (open && !open.window.isDestroyed()) {
      props.focusWindow(open)
      open.window.webContents.send('notifications:open', item)
      return { opened: true }
    }
    props.setPending('', item)
    await props.openProjectsWindow()
    return { opened: true }
  }
  const open = props.projectWindow(item.projectPath)
  if (open?.serverUrl) {
    props.focusWindow(open)
    open.window.webContents.send('notifications:open', item)
    return { opened: true }
  }
  if (!props.isRegisteredProject(item.projectPath)) {
    throw new Error('Project is not registered.')
  }
  props.setPending(item.projectPath, item)
  await props.openProjectWindow(item.projectPath)
  return { opened: true }
}
