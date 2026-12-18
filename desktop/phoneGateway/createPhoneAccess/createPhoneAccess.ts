import path from 'node:path'

import { BrowserWindow, ipcMain, powerMonitor } from 'electron'

import type {
  PhoneAccessSettings,
  PhoneAccessStatus,
  PhonePairing,
} from '../../../src/modules/phoneAccess/core'
import {
  createPhoneDevices,
  createPhonePairing,
  readPhonePushKeys,
  sendPhonePush,
  type PhonePushKeys,
} from '../../../src/modules/phoneAccess/server'
import { runningAgentCount } from '../../hostUpdater/hostUpdater'
import {
  startProjectServer,
  stopProjectServer,
} from '../../startProjectServer/startProjectServer'
import { createHeadlessServers } from '../../headlessServers/headlessServers'
import { createPhoneGateway } from '../createPhoneGateway/createPhoneGateway'
import { createPhonePushWatcher } from '../createPhonePushWatcher/createPhonePushWatcher'
import { createPhonePushSources } from '../phonePushSources/phonePushSources'
import {
  phoneAccessFiles,
  readPhoneAccessSettings,
  writePhoneAccessSettings,
} from '../phoneAccessSettingsFile/phoneAccessSettingsFile'
import { readTailscale, serveGateway, stopServingGateway } from '../tailscale/tailscale'

/** The gateway's loopback port; `tailscale serve` forwards HTTPS to it. */
export const PHONE_GATEWAY_PORT = 47821

const SWEEP_INTERVAL_MS = 60_000

/** Seconds without input after which a focused window no longer means the person is at the Mac. */
const AWAY_AFTER_IDLE_SECONDS = 120

/** Phones stay quiet while an Agent Center window has focus and the Mac is in use. */
const personAway = (): boolean =>
  BrowserWindow.getFocusedWindow() === null ||
  powerMonitor.getSystemIdleTime() >= AWAY_AFTER_IDLE_SECONDS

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
  /** The Agent Center checkout and user data the windowless servers start from. */
  home: string
  userData: string
  isAppWindow: (sender: Electron.WebContents) => boolean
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
  let sweep: NodeJS.Timeout | undefined
  /** The HTTPS address, which also signs pushes as their VAPID contact. */
  let address: string | undefined
  let pushKeys: PhonePushKeys | undefined
  const keys = (): PhonePushKeys =>
    (pushKeys ??= readPhonePushKeys({ file: files().pushKeys }).keys)

  const headless = createHeadlessServers({
    start: async (directory) => {
      const started = await startProjectServer({
        home: props.home,
        userData: props.userData,
        directory,
        isHome: false,
        globalSettingsRoot: props.settingsRoot(),
      })
      const stop = () => stopProjectServer({ server: started.server, url: started.url })
      if (!(await started.ready)) {
        await stop()
        throw new Error('The project server did not start.')
      }
      return {
        url: started.url,
        stop,
        exited: () =>
          started.server.exitCode !== null || started.server.signalCode !== null,
      }
    },
    agentsRunning: (directory) => runningAgentCount({ root: directory }).count > 0,
  })

  const gateway = createPhoneGateway({
    port: PHONE_GATEWAY_PORT,
    staticDirectory: path.join(props.buildDirectory, 'phone'),
    devices,
    pairing,
    projects: props.projects,
    serverFor: async (directory) => {
      const windowUrl = props.windowServerUrl(directory)
      if (windowUrl) return { url: windowUrl }
      const { url } = await headless.urlFor(directory)
      return { url, holdStream: () => headless.holdStream(directory) }
    },
    pushPublicKey: () => keys().publicKey,
    reportError: props.reportError,
  })

  const sources = createPhonePushSources()
  const pushes = createPhonePushWatcher({
    projects: props.projects,
    ...sources,
    targets: () => devices.pushTargets().targets,
    // Push services need an https contact; the tailnet address is Agent Center's own.
    send: async (target, payload) =>
      address
        ? sendPhonePush({
            subscription: target.subscription,
            payload,
            keys: keys(),
            subject: address,
          })
        : { gone: false },
    forget: (id) => void devices.setPush({ id, subscription: null }),
    shouldNotify: personAway,
    reportError: props.reportError,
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
    const served = await serveGateway({ port: PHONE_GATEWAY_PORT })
    if (served.error) error = served.error
    address = (await readTailscale()).url ?? address
    pushes.start()
    sweep ??= setInterval(
      () => void headless.sweep().catch(props.reportError),
      SWEEP_INTERVAL_MS,
    )
    sweep.unref?.()
  }

  const turnOff = async (): Promise<void> => {
    error = undefined
    pairing.cancel()
    pushes.stop()
    if (sweep) clearInterval(sweep)
    sweep = undefined
    await stopServingGateway()
    if (listening) await gateway.close()
    listening = false
    await headless.stopAll()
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

  const fromAppWindow = (sender: Electron.WebContents): void => {
    if (!props.isAppWindow(sender)) throw new Error('Invalid sender')
  }

  return {
    /** While phone access is on, ⌘Q leaves Agent Center running in the menu bar. */
    keepsRunning(): boolean {
      return settings.enabled && listening
    },
    start(): void {
      ipcMain.handle('phoneAccess:status', async (event) => {
        fromAppWindow(event.sender)
        return status()
      })
      ipcMain.handle('phoneAccess:save-settings', async (event, input: unknown) => {
        fromAppWindow(event.sender)
        settings = writePhoneAccessSettings({
          root: props.settingsRoot(),
          settings: input,
        }).settings
        await (settings.enabled ? turnOn() : turnOff())
        return status()
      })
      ipcMain.handle('phoneAccess:pair', async (event): Promise<PhonePairing> => {
        fromAppWindow(event.sender)
        const tailscale = await readTailscale()
        if (!settings.enabled || !listening || !tailscale.url)
          throw new Error('Turn on phone access and connect Tailscale first.')
        const issued = pairing.issue()
        return {
          url: `${tailscale.url}/#/pair/${issued.code}`,
          expiresAt: issued.expiresAt,
        }
      })
      ipcMain.handle('phoneAccess:revoke', async (event, id: unknown) => {
        fromAppWindow(event.sender)
        if (typeof id !== 'string') throw new Error('Choose a device.')
        devices.revoke({ id })
        return status()
      })
      if (settings.enabled) void turnOn().catch(props.reportError)
    },
    /** New desktop inbox entries (feature agent turns, merge reviews) for subscribed phones. */
    announce(items: Parameters<typeof pushes.announce>[0]): void {
      if (settings.enabled && listening)
        void pushes.announce(items).catch(props.reportError)
    },
    /** Closes the gateway and windowless servers; `tailscale serve` stays for the next launch. */
    async dispose(): Promise<void> {
      pushes.stop()
      if (sweep) clearInterval(sweep)
      sweep = undefined
      if (listening) await gateway.close().catch(() => undefined)
      listening = false
      await headless.stopAll().catch(() => undefined)
    },
  }
}
