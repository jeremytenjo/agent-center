import type { PhoneDevices } from '../../../../src/modules/phoneAccess/server/phoneDevices/phoneDevices'
import type { PhonePairingCodes } from '../../../../src/modules/phoneAccess/server/phonePairing/phonePairing'
import type { Project } from '../gatewayHttp/gatewayHttp'
import type {
  NotificationRefresh,
  HostNotificationList,
} from '../../../notifications/notificationProtocol'

/**
 * The phone gateway: one loopback HTTP server that `tailscale serve` exposes
 * over HTTPS. It serves the phone app, pairs phones, and passes a paired
 * phone's allowed API requests to the project's server. It never forwards
 * the desktop host token.
 */
export type PhoneGatewayProps = {
  port: number
  staticDirectory: string
  devices: PhoneDevices
  pairing: PhonePairingCodes
  projects: () => Project[]
  /** Personal Assistant's global workspace root, served under `/personal/api/*`. */
  personalRoot?: () => string
  serverFor: (
    directory: string,
  ) => Promise<{ url: string; holdStream?: () => () => void }>
  /** The VAPID public key phones subscribe with. */
  pushPublicKey: () => string
  /** The project's logo as a `data:` URL, when it has one. */
  projectLogo?: (directory: string) => Promise<string | undefined>
  /** Running agent and unread agent response counts for a project. */
  projectCounts?: (
    directory: string,
  ) => Promise<{ runningCount: number; unreadCount: number }>
  /** Shared host notification inbox, exposed to paired phones with opaque source ids. */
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
  }
  /** Optional host update status and apply trigger for the phone Settings page. */
  hostUpdate?: {
    status: () => Promise<{
      available: boolean
      preparing: boolean
      phase: 'idle' | 'preparing' | 'waiting' | 'failed'
      reason?: string
      message?: string
      currentCommit?: string
    }>
    apply: () => Promise<void>
  }
  /** Optional clock override for tests. */
  now?: () => number
  reportError: (error: unknown) => void
}

export type PhoneGatewayDevice = NonNullable<ReturnType<PhoneDevices['verify']>['device']>

export type PhoneGatewayContext = {
  props: PhoneGatewayProps
  activeDevices: Map<string, number>
  currentTime: () => number
  projectById: (id: string) => Project | undefined
}
