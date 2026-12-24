import { app, Notification, utilityProcess, type Tray } from 'electron'
import path from 'node:path'
import { z } from 'zod'
import { appRoute } from '../appWindows/appWindow'
import type { WindowRegistry } from '../appWindows/windowRegistry'
import { trayCountTitle } from '../tray/tray'
import { isPersonAtMac } from './isPersonAtMac/isPersonAtMac'
import type { HostNotification } from './notificationProtocol'
import { createNotificationHub } from './notifications'
import { openHostNotificationTarget } from './openHostNotification/openHostNotification'

const POLL_INTERVAL_MS = 30_000

type HubOptions = Parameters<typeof createNotificationHub>[0]

/**
 * Agent and email notifications across every registered project: the hub that
 * collects them in a worker, the system notifications it shows, the unread
 * count in the menu bar, and the IPC the notification pages use.
 */
export function createHostNotifications(props: {
  buildDirectory: string
  /** The Agent Center checkout, whose `public/` holds the notification images. */
  home: string
  windows: WindowRegistry
  /** The registered projects that are available on disk. */
  projects: HubOptions['projects']
  isRegisteredProject: (directory: string) => boolean
  emailRoot: () => string
  tray: () => Tray | undefined
  onChange: () => void
  onFresh: HubOptions['onFresh']
  openProjectWindow: (directory: string) => Promise<void>
  openProjectsWindow: () => Promise<void>
}) {
  const { windows } = props
  /** Notifications the user opened for projects that are still loading. */
  const pending = new Map<string, HostNotification>()

  /** Show a notification's agent or email in a window, opening one when needed. */
  const open = (item: HostNotification): Promise<{ opened: true }> =>
    openHostNotificationTarget({
      item,
      projectWindow: windows.projectWindow,
      recentWindow: windows.recent,
      focusWindow: windows.focus,
      isRegisteredProject: props.isRegisteredProject,
      setPending: (key, next) => pending.set(key, next),
      openProjectWindow: props.openProjectWindow,
      openProjectsWindow: props.openProjectsWindow,
    })

  const showNativeNotification = (item: HostNotification): void => {
    if (!Notification.isSupported()) return
    const notification = new Notification({
      title: item.title,
      subtitle: item.projectName,
      ...(item.body ? { body: item.body } : {}),
      // macOS shows this beside the text; the app icon on the left cannot change.
      ...(item.kind === 'email'
        ? { icon: path.join(props.home, 'public', 'email-logo.png') }
        : {}),
    })
    notification.on('click', () => void open(item).catch(() => undefined))
    notification.show()
  }

  const hub = createNotificationHub({
    worker: () => startNotificationWorker({ buildDirectory: props.buildDirectory }),
    projects: props.projects,
    currentProject: () => windows.recentProject()?.project,
    personalRoot: props.emailRoot,
    emailRoot: props.emailRoot,
    shouldAnnounce: () => !isPersonAtMac().atMac,
    announce: showNativeNotification,
    onChange: () => {
      windows.sendToAll('notifications:changed')
      props.onChange()
    },
    onFresh: props.onFresh,
    onUnreadCount: (count) => {
      const tray = props.tray()
      // The menu bar shows the unread count beside the Agent Center icon.
      tray?.setTitle(trayCountTitle({ count }), { fontType: 'monospacedDigit' })
      tray?.setToolTip(
        count > 0
          ? `${app.getName()} · ${count} unread notification${count === 1 ? '' : 's'}`
          : app.getName(),
      )
    },
  })

  const notificationItem = z.object({ projectPath: z.string(), id: z.string() })
  const routes = [
    appRoute({
      channel: 'notifications:list',
      mode: 'invoke',
      sender: 'window',
      args: [z.unknown()],
      handle: ({ args: [options] }) => {
        const request = (options ?? {}) as {
          includeArchived?: unknown
          refresh?: unknown
        }
        return hub.list({
          includeArchived: request.includeArchived === true,
          refresh: request.refresh === true,
        })
      },
    }),
    appRoute({
      channel: 'notifications:archive',
      mode: 'invoke',
      sender: 'window',
      denied: 'Invalid notification archive request.',
      args: [
        z.object({ archived: z.boolean(), items: z.array(notificationItem).optional() }),
      ],
      handle: ({ args: [request] }) =>
        hub.archive({
          archived: request.archived,
          ...(request.items ? { items: request.items } : {}),
        }),
    }),
    appRoute({
      channel: 'notifications:read',
      mode: 'invoke',
      sender: 'window',
      denied: 'Invalid notification read request.',
      args: [z.object({ items: z.array(notificationItem).optional() })],
      handle: ({ args: [request] }) =>
        hub.markRead(request.items ? { items: request.items } : {}),
    }),
    appRoute({
      channel: 'notifications:open',
      mode: 'invoke',
      sender: 'window',
      denied: 'Invalid notification.',
      args: [
        z.looseObject({ projectPath: z.string(), id: z.string(), featureId: z.string() }),
      ],
      handle: ({ args: [item] }) =>
        open(item as unknown as HostNotification).then(() => undefined),
    }),
    appRoute({
      channel: 'notifications:take-pending',
      mode: 'invoke',
      sender: 'window',
      handle: ({ target }) => {
        const key = target.projectsScreen ? '' : target.project
        const item = pending.get(key)
        if (!item) return null
        pending.delete(key)
        return item
      },
    }),
  ]

  return {
    hub,
    open,
    routes,
    /** Shows a native macOS banner for a live event (e.g. approval/question) when the person is away. */
    announceLive(item: HostNotification): void {
      if (!isPersonAtMac().atMac) showNativeNotification(item)
    },
    /** Polls the projects now and then every 30 seconds. */
    startPolling(): void {
      void hub.poll().catch(() => undefined)
      setInterval(() => void hub.poll().catch(() => undefined), POLL_INTERVAL_MS)
    },
  }
}

function startNotificationWorker(props: {
  buildDirectory: string
}): ReturnType<HubOptions['worker']> {
  const child = utilityProcess.fork(
    path.join(props.buildDirectory, 'notificationWorker.cjs'),
    [],
    {
      serviceName: 'Agent Center notifications',
      env: { ...process.env, AC_FEATURE_ID: '' },
    },
  )
  return {
    postMessage: (message) => child.postMessage(message),
    onMessage: (listener) => child.on('message', listener),
    onExit: (listener) => child.once('exit', listener),
  }
}
