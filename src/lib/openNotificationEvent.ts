import { openAgentRail } from '../hooks/useAgentRailOpen/useAgentRailOpen'
import type { NotificationItem } from '../components/NotificationPopover/NotificationPopover'

/**
 * Asks the agents rail to open a notification's agent. The desktop title bar
 * renders outside the app tree, and the rail unmounts while it is closed, so
 * the request is kept until a mounted rail takes it.
 */
export const OPEN_NOTIFICATION_EVENT = 'agent-center:open-notification'

let pending: NotificationItem | null = null

export function requestOpenNotification(notification: NotificationItem): void {
  pending = notification
  openAgentRail()
  window.dispatchEvent(new Event(OPEN_NOTIFICATION_EVENT))
}

export function takePendingNotification(): NotificationItem | null {
  const next = pending
  pending = null
  return next
}

/** True when the desktop title bar is shown and owns the notifications bell. */
export function titleBarOwnsNotifications(): boolean {
  return typeof window !== 'undefined' && Boolean(window.agentCenterDesktop?.isMac)
}
