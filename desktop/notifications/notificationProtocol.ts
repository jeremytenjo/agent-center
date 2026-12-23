import type { AgentNotification } from '../../src/core/agents/notifications/notifications'
import type { EmailNotification } from '../../src/modules/email/core/emailNotifications/emailNotifications'

export type NotificationEntry = AgentNotification | EmailNotification

/**
 * How a list request refreshes first: `true` runs a full sync, `'background'`
 * the same activity sync as the periodic poll, so a read in chat lands without
 * waiting for the next poll.
 */
export type NotificationRefresh = boolean | 'background'

/** How much syncing the worker does for one project before listing it. */
export type ProjectSyncMode = 'none' | 'activity' | 'full'

export type NotificationWorkerRequest =
  | {
      id: number
      type: 'list'
      includeArchived: boolean
      projects: { name: string; path: string; sync: ProjectSyncMode }[]
      personal?: { root: string; sync: 'none' | 'background' | 'full' }
      email?: { root: string; sync: 'none' | 'background' | 'full' }
    }
  | {
      id: number
      type: 'archive'
      archived: boolean
      /** Without `ids`, every notification in that project is changed. */
      targets: { path: string; ids?: string[] }[]
      personal?: { root: string; ids?: string[] }
      email?: { root: string; ids?: string[] }
    }
  | {
      id: number
      type: 'read'
      /** Without `ids`, every notification in that project is marked read. */
      targets: { path: string; ids?: string[] }[]
      personal?: { root: string; ids?: string[] }
      email?: { root: string; ids?: string[] }
    }

export type ProjectNotifications = {
  name: string
  path: string
  notifications: NotificationEntry[]
  error?: string
}

export type NotificationWorkerResponse = {
  id: number
  result?: { projects: ProjectNotifications[] }
  error?: string
}

/** One notification as the title bar shows it, tagged with its project or email account. */
export type HostNotification = NotificationEntry & {
  projectName: string
  projectPath: string
}

export type HostNotificationList = {
  notifications: HostNotification[]
  unreadCount: number
  errors: { projectName: string; message: string }[]
}
