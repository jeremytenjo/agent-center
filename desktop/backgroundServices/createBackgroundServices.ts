import type { BrowserWindow } from 'electron'

import type { AgentCenterBuild } from '../buildIdentity/buildIdentity'
import { createAppHeadlessServers } from '../headlessServers/createAppHeadlessServers/createAppHeadlessServers'
import { createAppJobScheduler } from '../jobScheduler/createAppJobScheduler/createAppJobScheduler'
import { registerPersonalConnectionsIpc } from '../personalConnectionsIpc/personalConnectionsIpc'
import { createPhoneAccess } from '../phoneGateway/createPhoneAccess/createPhoneAccess'

/**
 * Background services that share one pool of windowless servers:
 * phone access and the global Personal Assistant job scheduler.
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
  windowOf: (sender: Electron.WebContents) => BrowserWindow | undefined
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
    isAppWindow: (sender) => Boolean(props.windowOf(sender)),
    reportError: props.reportError,
  })
  const jobScheduler = createAppJobScheduler({
    build: props.build,
    globalRoot: props.settingsRoot,
    windowServer: props.windowServer,
    headless,
    reportError: props.reportError,
  })
  return {
    phoneAccess,
    jobScheduler,
    start(): void {
      registerPersonalConnectionsIpc({
        settingsRoot: props.settingsRoot,
        windowOf: props.windowOf,
      })
      phoneAccess.start()
      jobScheduler.start()
    },
    keepsRunning: (): boolean =>
      phoneAccess.keepsRunning() || jobScheduler.keepsRunning(),
    trayLine: (): string | undefined => jobScheduler.trayLine(),
    async dispose(): Promise<void> {
      await Promise.all([
        phoneAccess.dispose(),
        jobScheduler.dispose(),
        headless.dispose(),
      ])
    },
  }
}
