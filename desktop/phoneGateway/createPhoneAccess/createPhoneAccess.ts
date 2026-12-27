import path from 'node:path'

import { shell } from 'electron'
import { z } from 'zod'

import { PERSONAL_NOTIFICATION_SOURCE } from '../../../src/core/agents/notifications/notifications'
import {
  PHONE_GATEWAY_PORT,
  phoneGatewayPort,
} from '../../../src/modules/phoneAccess/core/phoneGatewayPort/phoneGatewayPort'
import type {
  PhoneAccessSettings,
  PhoneAccessStatus,
  PhonePairing,
} from '../../../src/modules/phoneAccess/core/phoneAccessSettings/phoneAccessSettings'
import { createPhoneDevices } from '../../../src/modules/phoneAccess/server/phoneDevices/phoneDevices'
import { createPhonePairing } from '../../../src/modules/phoneAccess/server/phonePairing/phonePairing'
import {
  readPhonePushKeys,
  sendPhonePush,
  type PhonePushKeys,
} from '../../../src/modules/phoneAccess/server/phonePush/phonePush'
import type { AppHeadlessServers } from '../../headlessServers/createAppHeadlessServers/createAppHeadlessServers'
import type { PhoneHostUpdateStatus } from '../../hostUpdater/hostUpdater'
import { ipcRouteFor } from '../../ipcRoutes/ipcRoute'
import { isPersonAtMac } from '../../notifications/isPersonAtMac/isPersonAtMac'
import type {
  HostNotification,
  HostNotificationList,
  NotificationRefresh,
} from '../../notifications/notificationProtocol'
import { readProjectCounts, readProjectLogo } from '../../projects/projects'
import { createPhoneGateway } from '../createPhoneGateway/createPhoneGateway'
import { createPhonePushWatcher } from '../createPhonePushWatcher/createPhonePushWatcher'
import { createPhonePushSources } from '../phonePushSources/phonePushSources'
import {
  phoneAccessFiles,
  readPhoneAccessSettings,
  writePhoneAccessSettings,
} from '../phoneAccessSettingsFile/phoneAccessSettingsFile'
import { readTailscale, serveGateway, stopServingGateway } from '../tailscale/tailscale'

export { PHONE_GATEWAY_PORT } from '../../../src/modules/phoneAccess/core/phoneGatewayPort/phoneGatewayPort'

/** Phones stay quiet while an Agent Center window has focus and the Mac is in use. */
const personAway = (): boolean => !isPersonAtMac().atMac

const messageOf = (error: unknown): string =>
  (error as NodeJS.ErrnoException)?.code === 'EADDRINUSE'
    ? 'Another Agent Center build already serves phone access. Turn it off there first.'
    : error instanceof Error
      ? error.message
      : String(error)

/**
 * Phone access: the gateway, `tailscale serve` in front of it, paired phones,
 * and windowless servers for projects the phone opens. Off by default; the
 * desktop settings card turns it on and shows the pairing QR code.
 */
export function createPhoneAccess(props: {
  /** desktop/.build, where `vite build --mode phone` writes the phone app. */
  buildDirectory: string
  settingsRoot: () => string
  projects: () => { name: string; path: string; available: boolean }[]
  /** The server of the project's open window, which the phone shares. */
  windowServerUrl: (directory: string) => string | undefined
  /** Shared windowless project servers for projects without an open window. */
  headless: Pick<AppHeadlessServers, 'urlFor' | 'holdStream'>
  /** Shared desktop notification hub, exposed to the PWA inbox and live Mac banners. */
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
  const files = () => phoneAccessFiles({ root: props.settingsRoot() })
  const devices = createPhoneDevices({ file: files().devices })
  const pairing = createPhonePairing()
  let settings: PhoneAccessSettings = readPhoneAccessSettings({
    root: props.settingsRoot(),
  }).settings
  let listening = false
  let error: string | undefined
  /** The HTTPS address, which also signs pushes as their VAPID contact. */
  let address: string | undefined
  let pushKeys: PhonePushKeys | undefined
  const keys = (): PhonePushKeys =>
    (pushKeys ??= readPhonePushKeys({ file: files().pushKeys }).keys)

  const port = phoneGatewayPort({ env: process.env }).port ?? PHONE_GATEWAY_PORT
  const { gateway, pushes } = connectPhoneServices({
    props,
    devices,
    pairing,
    port,
    keys,
    getAddress: () => address,
  })
  const turnOn = async (): Promise<void> => {
    error = undefined
    if (!listening) {
      try {
        await gateway.listen()
        listening = true
      } catch (reason) {
        error = messageOf(reason)
        return
      }
    }
    const served = await serveGateway({ port })
    if (served.error) error = served.error
    address = (await readTailscale()).url ?? address
    pushes.start()
  }

  const turnOff = async (): Promise<void> => {
    error = undefined
    pairing.cancel()
    pushes.stop()
    await stopServingGateway()
    if (listening) await gateway.close()
    listening = false
  }

  const status = async (): Promise<PhoneAccessStatus> => {
    const tailscale = await readTailscale()
    address = tailscale.url ?? address
    return {
      settings,
      listening,
      tailscale,
      ...(error ? { error } : {}),
      devices: devices.list().devices,
    }
  }

  const route = ipcRouteFor<unknown>()

  /** The pairing and settings card in the desktop app. */
  const routes = [
    route({
      channel: 'phoneAccess:status',
      mode: 'invoke',
      sender: 'window',
      handle: () => status(),
    }),
    route({
      channel: 'phoneAccess:save-settings',
      mode: 'invoke',
      sender: 'window',
      args: [z.unknown()],
      handle: async ({ args: [input] }) => {
        settings = writePhoneAccessSettings({
          root: props.settingsRoot(),
          settings: input,
        }).settings
        await (settings.enabled ? turnOn() : turnOff())
        return status()
      },
    }),
    ...phonePairingRoutes({ pairing, available: () => settings.enabled && listening }),
    route({
      channel: 'phoneAccess:revoke',
      mode: 'invoke',
      sender: 'window',
      invalid: 'Choose a device.',
      args: [z.string()],
      handle: ({ args: [id] }) => {
        devices.revoke({ id })
        return status()
      },
    }),
  ]

  return {
    routes,
    start(): void {
      if (settings.enabled) void turnOn().catch(props.reportError)
    },
    /** New desktop inbox entries (feature agent turns, merge reviews) for subscribed phones. */
    announce(items: Parameters<typeof pushes.announce>[0]): void {
      if (settings.enabled && listening)
        void pushes.announce(items).catch(props.reportError)
    },
    /** Closes the gateway; `tailscale serve` stays for the next launch. */
    async dispose(): Promise<void> {
      pushes.stop()
      if (listening) await gateway.close().catch(() => undefined)
      listening = false
    },
  }
}

function connectPhoneServices({
  props,
  devices,
  pairing,
  port,
  keys,
  getAddress,
}: {
  props: Parameters<typeof createPhoneAccess>[0]
  devices: ReturnType<typeof createPhoneDevices>
  pairing: ReturnType<typeof createPhonePairing>
  port: number
  keys: () => PhonePushKeys
  getAddress: () => string | undefined
}) {
  const gateway = createPhoneGateway({
    port,
    staticDirectory: path.join(props.buildDirectory, 'phone'),
    devices,
    pairing,
    projects: props.projects,
    personalRoot: props.settingsRoot,
    serverFor: async (directory) => {
      const windowUrl = props.windowServerUrl(directory)
      if (windowUrl) return { url: windowUrl }
      const { url } = await props.headless.urlFor(directory)
      return { url, holdStream: () => props.headless.holdStream(directory) }
    },
    pushPublicKey: () => keys().publicKey,
    projectLogo: async (directory) => (await readProjectLogo({ directory })).favicon,
    projectCounts: (directory) => readProjectCounts({ directory }),
    ...(props.notifications ? { notifications: props.notifications } : {}),
    ...(props.hostUpdate ? { hostUpdate: props.hostUpdate } : {}),
    reportError: props.reportError,
  })

  const sources = createPhonePushSources()
  const pushes = createPhonePushWatcher({
    projects: props.projects,
    personalRoot: props.settingsRoot,
    ...sources,
    targets: () => devices.pushTargets().targets,
    // Push services need an https contact; the tailnet address is Agent Center's own.
    send: async (target, payload) => {
      const address = getAddress()
      if (!address) return { gone: false }
      const inbox = await props.notifications
        ?.list({ includeArchived: false, refresh: false })
        .catch(() => undefined)
      return sendPhonePush({
        subscription: target.subscription,
        payload: { ...payload, ...(inbox ? { unreadCount: inbox.unreadCount } : {}) },
        keys: keys(),
        subject: address,
      })
    },
    forget: (id) => void devices.setPush({ id, subscription: null }),
    shouldNotify: personAway,
    shouldNotifyTarget: (id) => !gateway.isDeviceActive({ id }).active,
    onAttentionEvent: ({ projectPath, projectName, personal, event }) => {
      if (event.kind !== 'approval' && event.kind !== 'question') return
      props.notifications?.announceLive?.({
        id: `attention:${event.kind}:${event.conversationId}`,
        kind: 'attention',
        featureId: event.feature?.featureId ?? '',
        ...(event.feature?.agentId ? { agentId: event.feature.agentId } : {}),
        conversationId: event.conversationId,
        ...(personal ? { isPersonal: true } : {}),
        title:
          event.kind === 'approval'
            ? `${event.title} needs approval`
            : `${event.title} has a question`,
        body: event.detail,
        dedupeKey: `attention:${event.kind}:${event.conversationId}`,
        createdAt: new Date().toISOString(),
        projectName,
        projectPath: personal ? PERSONAL_NOTIFICATION_SOURCE : projectPath,
      })
    },
    reportError: props.reportError,
  })

  return { gateway, pushes }
}

function phonePairingRoutes({
  pairing,
  available,
}: {
  pairing: ReturnType<typeof createPhonePairing>
  available: () => boolean
}) {
  const route = ipcRouteFor<unknown>()
  const NOT_ON = 'Turn on phone access and connect Tailscale first.'
  return [
    route({
      channel: 'phoneAccess:pair',
      mode: 'invoke',
      sender: 'window',
      handle: async (): Promise<PhonePairing> => {
        const tailscale = await readTailscale()
        if (!available() || !tailscale.url) throw new Error(NOT_ON)
        const issued = pairing.issue()
        return {
          url: `${tailscale.url}/#/pair/${issued.code}`,
          expiresAt: issued.expiresAt,
        }
      },
    }),
    route({
      channel: 'phoneAccess:open-url',
      mode: 'invoke',
      sender: 'window',
      invalid: 'Invalid URL.',
      args: [z.string()],
      handle: async ({ args: [input] }) => {
        const tailscale = await readTailscale()
        if (!available() || !tailscale.url) throw new Error(NOT_ON)
        let target: URL
        try {
          target = new URL(input)
        } catch {
          throw new Error('Invalid URL.')
        }
        const expected = new URL(tailscale.url)
        if (target.origin !== expected.origin)
          throw new Error('Only the phone access address can be opened here.')
        await shell.openExternal(target.toString())
      },
    }),
  ]
}
