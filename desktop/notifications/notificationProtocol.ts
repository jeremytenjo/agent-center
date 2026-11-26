import type { AgentNotification } from '../../src/core/agents/notifications/notifications'

/** How much syncing the worker does for one project before listing it. */
export type ProjectSyncMode = 'none' | 'activity' | 'full'

export type NotificationWorkerRequest =
  | {
      id: number
      type: 'list'
      includeArchived: boolean
      projects: { name: string; path: string; sync: ProjectSyncMode }[]
    }
  | {
      id: number
      type: 'archive'
      archived: boolean
      /** Without `ids`, every notification in that project is changed. */
      targets: { path: string; ids?: string[] }[]
    }

export type ProjectNotifications = {
  name: string
  path: string
  notifications: AgentNotification[]
  error?: string
}

export type NotificationWorkerResponse = {
  id: number
  result?: { projects: ProjectNotifications[] }
  error?: string
}

/** One notification as the title bar shows it, tagged with its project. */
export type HostNotification = AgentNotification & {
  projectName: string
  projectPath: string
}

export type HostNotificationList = {
  notifications: HostNotification[]
  unreadCount: number
  errors: { projectName: string; message: string }[]
}
