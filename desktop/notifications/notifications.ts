import { PERSONAL_NOTIFICATION_SOURCE } from '../../src/core/agents/notifications/notifications'
import { EMAIL_NOTIFICATION_SOURCE } from '../../src/modules/email/core/emailNotifications/emailNotifications'
import type {
  HostNotification,
  HostNotificationList,
  NotificationWorkerRequest,
  NotificationRefresh,
  NotificationWorkerResponse,
  ProjectNotifications,
  ProjectSyncMode,
} from './notificationProtocol'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

const byNewest = (left: HostNotification, right: HostNotification): number =>
  right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)

/** Flatten per-project lists into one newest-first inbox tagged with project names. */
export function mergeProjectNotifications(props: {
  projects: ProjectNotifications[]
}): HostNotificationList {
  const notifications = props.projects
    .flatMap((project) =>
      project.notifications.map((notification) => ({
        ...notification,
        projectName:
          notification.kind === 'email' ? notification.emailAccountLabel : project.name,
        projectPath: project.path,
      })),
    )
    .sort(byNewest)
  return {
    notifications,
    unreadCount: notifications.filter(
      (notification) => !notification.archivedAt && !notification.readAt,
    ).length,
    errors: props.projects.flatMap((project) =>
      project.error ? [{ projectName: project.name, message: project.error }] : [],
    ),
  }
}

export const notificationKey = (props: { projectPath: string; id: string }): string =>
  `${props.projectPath}\u0000${props.id}`

/**
 * Inbox entries not seen in an earlier poll. The first poll only records a
 * baseline so opening the app never replays old notifications, and an entry
 * already read in chat is never announced.
 */
export function findNewNotifications(props: {
  seen: Set<string> | null
  notifications: HostNotification[]
}): { fresh: HostNotification[]; seen: Set<string> } {
  const next = new Set(props.notifications.map((item) => notificationKey(item)))
  if (!props.seen) return { fresh: [], seen: next }
  const previous = props.seen
  const fresh = props.notifications.filter(
    (item) => !item.archivedAt && !item.readAt && !previous.has(notificationKey(item)),
  )
  // Keep earlier keys so an entry archived and restored is not announced twice.
  previous.forEach((key) => next.add(key))
  return { fresh, seen: next }
}

export type NotificationWorker = {
  postMessage: (message: NotificationWorkerRequest) => void
  onMessage: (listener: (message: NotificationWorkerResponse) => void) => void
  onExit: (listener: () => void) => void
}

export type HubProject = { name: string; path: string }

/** A background refresh this soon after the last poll reuses its result. */
const BACKGROUND_REFRESH_MIN_MS = 5_000

/**
 * The desktop host's view of every registered project's inbox. It talks to the
 * notification worker, announces new entries while the window is in the
 * background, and serves the title bar bell on every screen.
 */
export function createNotificationHub(props: {
  worker: () => NotificationWorker
  projects: () => HubProject[]
  /** The open project, which also syncs merge reviews. */
  currentProject: () => string | undefined
  /** Global settings root that stores Personal Assistant conversations. */
  personalRoot?: () => string | undefined
  /** Global settings root that stores connected email accounts. */
  emailRoot?: () => string | undefined
  shouldAnnounce: () => boolean
  announce: (notification: HostNotification) => void
  onChange: () => void
  /** The inbox size across every project, after each poll or archive. */
  onUnreadCount?: (count: number) => void
  /** Every new entry after the first poll, whether or not it was announced here. */
  onFresh?: (notifications: HostNotification[]) => void
}) {
  let worker: NotificationWorker | undefined
  let nextId = 1
  const pending = new Map<
    number,
    {
      resolve: (result: ProjectNotifications[]) => void
      reject: (error: Error) => void
    }
  >()
  let seen: Set<string> | null = null
  let polling: Promise<HostNotificationList> | undefined
  let lastPolledAt = 0

  const request = (
    message: DistributiveOmit<NotificationWorkerRequest, 'id'>,
  ): Promise<ProjectNotifications[]> => {
    if (!worker) {
      const started = props.worker()
      worker = started
      started.onMessage((response) => {
        const entry = pending.get(response.id)
        if (!entry) return
        pending.delete(response.id)
        if (response.error) entry.reject(new Error(response.error))
        else entry.resolve(response.result?.projects ?? [])
      })
      // A crashed worker fails its open requests; the next request starts a new one.
      started.onExit(() => {
        if (worker === started) worker = undefined
        pending.forEach((entry) => entry.reject(new Error('Notifications stopped.')))
        pending.clear()
      })
    }
    const id = nextId++
    const active = worker
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      active.postMessage({ ...message, id } as NotificationWorkerRequest)
    })
  }

  const list = async (options: {
    includeArchived: boolean
    sync: 'none' | 'background' | 'full'
  }): Promise<HostNotificationList> => {
    const current = props.currentProject()
    const personalRoot = props.personalRoot?.()
    const emailRoot = props.emailRoot?.()
    const projects = await request({
      type: 'list',
      includeArchived: options.includeArchived,
      projects: props.projects().map((project) => {
        const sync: ProjectSyncMode =
          options.sync === 'none'
            ? 'none'
            : options.sync === 'full' || project.path === current
              ? 'full'
              : 'activity'
        return { ...project, sync }
      }),
      ...(personalRoot ? { personal: { root: personalRoot, sync: options.sync } } : {}),
      ...(emailRoot ? { email: { root: emailRoot, sync: options.sync } } : {}),
    })
    return mergeProjectNotifications({ projects })
  }

  const poll = (sync: 'background' | 'full' = 'background') => {
    polling ??= list({ includeArchived: false, sync })
      .then((view) => {
        const result = findNewNotifications({
          seen,
          notifications: view.notifications,
        })
        const baselined = seen !== null
        const announce = baselined && props.shouldAnnounce()
        seen = result.seen
        if (announce) result.fresh.forEach((notification) => props.announce(notification))
        if (baselined && result.fresh.length > 0) props.onFresh?.(result.fresh)
        if (result.fresh.length > 0) props.onChange()
        props.onUnreadCount?.(view.unreadCount)
        return view
      })
      .finally(() => {
        polling = undefined
        lastPolledAt = Date.now()
      })
    return polling
  }

  const changed = async (): Promise<void> => {
    props.onChange()
    if (props.onUnreadCount) {
      const view = await list({ includeArchived: false, sync: 'none' })
      props.onUnreadCount(view.unreadCount)
    }
  }

  return {
    poll,
    async list(options: { includeArchived: boolean; refresh: NotificationRefresh }) {
      if (options.refresh === 'background') {
        if (Date.now() - lastPolledAt >= BACKGROUND_REFRESH_MIN_MS)
          await poll('background').catch(() => undefined)
      } else if (options.refresh) await poll('full').catch(() => undefined)
      return list({ includeArchived: options.includeArchived, sync: 'none' })
    },
    async archive(options: {
      archived: boolean
      items?: { projectPath: string; id: string }[]
    }) {
      await request({
        type: 'archive',
        archived: options.archived,
        ...notificationTargets({ sources: props, items: options.items }),
      })
      await changed()
    },
    /** Marks entries read; they stay in the inbox but leave the unread count. */
    async markRead(options: { items?: { projectPath: string; id: string }[] }) {
      await request({
        type: 'read',
        ...notificationTargets({ sources: props, items: options.items }),
      })
      await changed()
    },
  }
}

/** Which projects, Personal Assistant, and email entries an archive or read request touches. */
function notificationTargets(options: {
  sources: Pick<
    Parameters<typeof createNotificationHub>[0],
    'projects' | 'personalRoot' | 'emailRoot'
  >
  items?: { projectPath: string; id: string }[]
}) {
  const known = new Set(options.sources.projects().map((project) => project.path))
  const personalRoot = options.sources.personalRoot?.()
  const emailRoot = options.sources.emailRoot?.()
  const personalIds = options.items
    ?.filter((item) => item.projectPath === PERSONAL_NOTIFICATION_SOURCE)
    .map((item) => item.id)
  const emailIds = options.items
    ?.filter((item) => item.projectPath === EMAIL_NOTIFICATION_SOURCE)
    .map((item) => item.id)
  const targets = options.items
    ? [...new Set(options.items.map((item) => item.projectPath))]
        .filter((path) => known.has(path))
        .map((path) => ({
          path,
          ids: options
            .items!.filter((item) => item.projectPath === path)
            .map((item) => item.id),
        }))
    : [...known].map((path) => ({ path }))
  const personal =
    personalRoot && (!options.items || (personalIds && personalIds.length > 0))
      ? { root: personalRoot, ...(personalIds ? { ids: personalIds } : {}) }
      : undefined
  const email =
    emailRoot && (!options.items || (emailIds && emailIds.length > 0))
      ? { root: emailRoot, ...(emailIds ? { ids: emailIds } : {}) }
      : undefined
  return {
    targets,
    ...(personal ? { personal } : {}),
    ...(email ? { email } : {}),
  }
}
