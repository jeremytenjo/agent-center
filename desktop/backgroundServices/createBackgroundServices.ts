import type { AgentCenterBuild } from '../buildIdentity/buildIdentity'
import { createAppHeadlessServers } from '../headlessServers/createAppHeadlessServers/createAppHeadlessServers'
import { createPhoneAccess } from '../phoneGateway/createPhoneAccess/createPhoneAccess'
import { createAppRecipeScheduler } from '../recipeScheduler/createAppRecipeScheduler/createAppRecipeScheduler'

/**
 * Background services that share one pool of windowless project servers:
 * phone access and the recipe scheduler.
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
  isAppWindow: (sender: Electron.WebContents) => boolean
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
    isAppWindow: props.isAppWindow,
    reportError: props.reportError,
  })
  const recipeScheduler = createAppRecipeScheduler({
    build: props.build,
    projects: props.projects,
    windowServer: props.windowServer,
    headless,
    reportError: props.reportError,
  })
  return {
    phoneAccess,
    recipeScheduler,
    start(): void {
      phoneAccess.start()
      recipeScheduler.start()
    },
    keepsRunning: (): boolean =>
      phoneAccess.keepsRunning() || recipeScheduler.keepsRunning(),
    trayLine: (): string | undefined => recipeScheduler.trayLine(),
    async dispose(): Promise<void> {
      await Promise.all([
        phoneAccess.dispose(),
        recipeScheduler.dispose(),
        headless.dispose(),
      ])
    },
  }
}
