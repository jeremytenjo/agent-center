import { openAgentRail } from '@agent-center/modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import type { NotificationItem } from '@agent-center/components/NotificationPopover/NotificationPopover'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import { isPhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'

/**
 * Asks the agents rail to open a notification's agent. The desktop title bar
 * renders outside the app tree, and the rail unmounts while it is closed, so
 * the request is kept until a mounted rail takes it.
 */
export const OPEN_NOTIFICATION_EVENT = 'agent-center:open-notification'

let pending: NotificationItem | null = null

export function requestOpenNotification(notification: NotificationItem): void {
  if (notification.url) {
    window.location.assign(notification.url)
    return
  }
  if (notification.kind === 'email') {
    const accountSegment = notification.emailAccountId
      ? `/${encodeURIComponent(notification.emailAccountId)}`
      : ''
    const query = notification.emailThreadId
      ? `?thread=${encodeURIComponent(notification.emailThreadId)}`
      : ''
    window.location.hash = `#/email${accountSegment}${query}`
    return
  }
  if (notification.isPersonal || notification.projectPath === '__personal__') {
    const query = notification.conversationId
      ? `?conversation=${encodeURIComponent(notification.conversationId)}`
      : ''
    window.location.hash = `#/personal-assistant${query}`
    return
  }
  pending = notification
  openAgentRail()
  window.dispatchEvent(new Event(OPEN_NOTIFICATION_EVENT))
}

export function takePendingNotification(): NotificationItem | null {
  const next = pending
  pending = null
  return next
}

/** True when the desktop title bar or phone header owns the notifications bell. */
export function titleBarOwnsNotifications(): boolean {
  return Boolean(desktopBridge()?.isMac) || isPhoneLayout()
}
