import { apiPost, apiGet } from '../../../../utils/api/api/api'
import { desktopBridge } from '../../../../utils/host/host/host'

export type NotificationScopeView =
  | { kind: 'global' }
  | { kind: 'feature'; featureId: string }
  | { kind: 'agent'; featureId: string; agentId: string }

export type NotificationItem = {
  id: string
  kind:
    | 'agent-activity'
    | 'merge-review'
    | 'conversation-activity'
    | 'attention'
    | 'email'
  featureId: string
  agentId?: string
  conversationId?: string
  isPersonal?: boolean
  title: string
  body?: string
  dedupeKey: string
  createdAt: string
  archivedAt?: string
  readAt?: string
  reviewId?: string
  emailAccountId?: string
  emailThreadId?: string
  /** Set by the desktop host, whose inbox spans every registered project and email account. */
  projectName?: string
  projectPath?: string
  /** Behind the phone gateway, the page the notification opens. */
  url?: string
}

export type NotificationListResponse = {
  notifications: NotificationItem[]
  unreadCount: number
  errors?: { projectName: string; message: string }[]
}

/** Where the bell reads its inbox: one project's API or the desktop host. */
type NotificationSource = {
  key: string
  list: (props: {
    includeArchived: boolean
    refresh: boolean
  }) => Promise<NotificationListResponse>
  archive: (props: { archived: boolean; items?: NotificationItem[] }) => Promise<void>
  /** Without `items`, every inbox entry in this view. */
  markRead: (props: { items?: NotificationItem[] }) => Promise<void>
  /** The host polls every project itself; a project view asks its server to sync. */
  syncInBackground: boolean
  subscribe?: (onChange: () => void) => () => void
}

export const projectSource = (props: {
  scope: NotificationScopeView
}): NotificationSource => ({
  key: `project:${notificationsPath({ scope: props.scope, includeArchived: false })}`,
  syncInBackground: true,
  list: ({ includeArchived, refresh }) =>
    refresh
      ? apiPost<NotificationListResponse>({
          path: '/api/notifications/sync',
          body: { scope: props.scope, includeArchived },
        })
      : apiGet<NotificationListResponse>({
          path: notificationsPath({ scope: props.scope, includeArchived }),
        }),
  archive: async ({ archived, items }) => {
    await apiPost<NotificationListResponse>({
      path: '/api/notifications/archive',
      body: {
        action: archived ? 'archive' : 'restore',
        ...(items ? { ids: items.map((item) => item.id) } : {}),
        scope: props.scope,
      },
    })
  },
  markRead: async ({ items }) => {
    await apiPost<NotificationListResponse>({
      path: '/api/notifications/read',
      body: {
        ...(items ? { ids: items.map((item) => item.id) } : {}),
        scope: props.scope,
      },
    })
  },
})

const hostItems = (props: {
  items?: NotificationItem[]
}): { items?: { projectPath: string; id: string }[] } =>
  props.items
    ? {
        items: props.items.flatMap((item) =>
          item.projectPath ? [{ projectPath: item.projectPath, id: item.id }] : [],
        ),
      }
    : {}

export const desktopSource = (): NotificationSource | null => {
  const bridge = desktopBridge()
  if (
    !bridge?.listNotifications ||
    !bridge.archiveNotifications ||
    !bridge.markNotificationsRead
  )
    return null
  const list = bridge.listNotifications
  const archive = bridge.archiveNotifications
  const markRead = bridge.markNotificationsRead
  return {
    key: 'desktop:notifications',
    syncInBackground: false,
    list: (props) => list(props),
    archive: async ({ archived, items }) => {
      await archive({ archived, ...hostItems({ items }) })
    },
    markRead: async ({ items }) => {
      await markRead(hostItems({ items }))
    },
    ...(bridge.onNotificationsChanged
      ? { subscribe: bridge.onNotificationsChanged }
      : {}),
  }
}

type GatewayNotification = {
  id: string
  sourceId: string
  kind: NotificationItem['kind']
  title: string
  body?: string
  projectName: string
  url: string
  createdAt: string
  readAt?: string
  archivedAt?: string
}

const gatewayPost = async (path: string, body: unknown): Promise<void> => {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
}

const gatewayItems = (items?: NotificationItem[]) =>
  items
    ? {
        items: items.flatMap((item) =>
          item.projectPath ? [{ sourceId: item.projectPath, id: item.id }] : [],
        ),
      }
    : {}

/**
 * Behind the phone gateway the bell reads the desktop host's inbox, which spans
 * every project and email account, through the gateway; each item names the
 * page it opens. The gateway never shows a project's folder.
 */
export const gatewaySource = (): NotificationSource => ({
  key: 'gateway:notifications',
  syncInBackground: false,
  list: async ({ includeArchived, refresh }) => {
    const query = new URLSearchParams()
    if (includeArchived) query.set('includeArchived', '1')
    if (refresh) query.set('refresh', '1')
    const response = await fetch(`/gateway/notifications?${query.toString()}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    const body = (await response.json()) as {
      notifications: GatewayNotification[]
      unreadCount: number
    }
    return {
      unreadCount: body.unreadCount,
      notifications: body.notifications.map((item) => ({
        id: item.id,
        kind: item.kind,
        featureId: '',
        title: item.title,
        ...(item.body ? { body: item.body } : {}),
        dedupeKey: `${item.sourceId}:${item.id}`,
        createdAt: item.createdAt,
        ...(item.readAt ? { readAt: item.readAt } : {}),
        ...(item.archivedAt ? { archivedAt: item.archivedAt } : {}),
        projectName: item.projectName,
        projectPath: item.sourceId,
        url: item.url,
      })),
    }
  },
  archive: ({ archived, items }) =>
    gatewayPost('/gateway/notifications/archive', { archived, ...gatewayItems(items) }),
  markRead: ({ items }) =>
    gatewayPost('/gateway/notifications/read', gatewayItems(items)),
})

const notificationsPath = (props: {
  scope: NotificationScopeView
  includeArchived: boolean
}): string => {
  const query = new URLSearchParams()
  query.set('scope', props.scope.kind)
  if (props.scope.kind !== 'global') query.set('featureId', props.scope.featureId)
  if (props.scope.kind === 'agent') query.set('agentId', props.scope.agentId)
  if (props.includeArchived) query.set('includeArchived', '1')
  return `/api/notifications?${query.toString()}`
}
