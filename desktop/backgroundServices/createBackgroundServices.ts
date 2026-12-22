import type { AgentCenterBuild } from '../buildIdentity/buildIdentity'
import { createAppHeadlessServers } from '../headlessServers/createAppHeadlessServers/createAppHeadlessServers'
import type { PhoneHostUpdateStatus } from '../hostUpdater/hostUpdater'
import type {
  HostNotification,
  HostNotificationList,
  NotificationRefresh,
} from '../notifications/notificationProtocol'
import { personalConnectionsRoutes } from '../personalConnectionsRoutes/personalConnectionsRoutes'
import { createPhoneAccess } from '../phoneGateway/createPhoneAccess/createPhoneAccess'
import { createAppScheduler } from '../scheduler/createAppScheduler/createAppScheduler'

/**
 * Background services that share one pool of windowless servers:
 * phone access and the scheduler (Personal Assistant jobs and scheduled posts).
 */
export function createBackgroundServices(props: {
  build: AgentCenterBuild
  buildDirectory: string
  home: string
  userData: string
  settingsRoot: () => string
  projects: () => { name: string; path: string; available: boolean }[]
  windowServer: (
    directory: string,
  ) => { serverUrl?: string; publishingHostToken?: string } | undefined
  notifications?: {
    list: (options: {
      includeArchived: boolean
      refresh: NotificationRefresh
    }) => Promise<HostNotificationList>
    markRead: (options: {
      items?: { projectPath: string; id: string }[]
    }) => Promise<void>
    archive: (options: {
      archived: boolean
      items?: { projectPath: string; id: string }[]
    }) => Promise<void>
    announceLive?: (item: HostNotification) => void
  }
  hostUpdate?: {
    status: () => Promise<PhoneHostUpdateStatus>
    apply: () => Promise<void>
  }
  reportError: (error: unknown) => void
}) {
  const headless = createAppHeadlessServers({
    home: props.home,
    userData: props.userData,
    settingsRoot: props.settingsRoot,
    reportError: props.reportError,
  })
  const phoneAccess = createPhoneAccess({
    buildDirectory: props.buildDirectory,
    settingsRoot: props.settingsRoot,
    projects: props.projects,
    windowServerUrl: (directory) => props.windowServer(directory)?.serverUrl,
    headless,
    ...(props.notifications ? { notifications: props.notifications } : {}),
    ...(props.hostUpdate ? { hostUpdate: props.hostUpdate } : {}),
    reportError: props.reportError,
  })
  const scheduler = createAppScheduler({
    build: props.build,
    globalRoot: props.settingsRoot,
    projects: props.projects,
    windowServer: props.windowServer,
    headless,
    reportError: props.reportError,
  })
  return {
    phoneAccess,
    scheduler,
    /** Phone access settings and the Personal Assistant's Gmail connection. */
    routes: [
      ...phoneAccess.routes,
      ...personalConnectionsRoutes({ settingsRoot: props.settingsRoot }),
    ],
    start(): void {
      phoneAccess.start()
      scheduler.start()
    },
    trayLine: (): string | undefined => scheduler.trayLine(),
    async dispose(): Promise<void> {
      await Promise.all([phoneAccess.dispose(), scheduler.dispose(), headless.dispose()])
    },
  }
}
