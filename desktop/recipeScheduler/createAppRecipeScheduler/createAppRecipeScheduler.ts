import { runningAgentCount } from '../../hostUpdater/hostUpdater'
import { createHeadlessServers } from '../../headlessServers/headlessServers'
import {
  startProjectServer,
  stopProjectServer,
} from '../../startProjectServer/startProjectServer'
import type { AgentCenterBuild } from '../../buildIdentity/buildIdentity'
import { formatNextRun } from '../../../src/modules/recipes/core'
import { createRecipeScheduler, recipeSchedulerEnabled } from '../recipeScheduler'

const SWEEP_INTERVAL_MS = 60_000

/**
 * Agent Center's recipe scheduler with its windowless servers. A project with
 * an open window fires through that window's server; any other gets a
 * windowless server that stops once idle and no agent runs there. In Agent
 * Center Preview it stays off unless AGENT_CENTER_RECIPE_SCHEDULER=1.
 */
export function createAppRecipeScheduler(props: {
  build: AgentCenterBuild
  home: string
  userData: string
  settingsRoot: () => string
  projects: () => { name: string; path: string; available: boolean }[]
  /** The open window's server for a project, with the host token it was started with. */
  windowServer: (
    directory: string,
  ) => { serverUrl?: string; publishingHostToken?: string } | undefined
  reportError: (error: unknown) => void
}) {
  const { enabled } = recipeSchedulerEnabled({ build: props.build, env: process.env })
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
        hostToken: started.hostToken,
        stop,
        exited: () =>
          started.server.exitCode !== null || started.server.signalCode !== null,
      }
    },
    agentsRunning: (directory) => runningAgentCount({ root: directory }).count > 0,
  })
  const scheduler = createRecipeScheduler({
    projects: props.projects,
    serverFor: async (directory) => {
      const window = props.windowServer(directory)
      if (window?.serverUrl && window.publishingHostToken)
        return { url: window.serverUrl, hostToken: window.publishingHostToken }
      return headless.urlFor(directory)
    },
    reportError: props.reportError,
  })
  let sweep: NodeJS.Timeout | undefined
  return {
    start(): void {
      if (!enabled) return
      scheduler.start()
      sweep = setInterval(
        () => void headless.sweep().catch(props.reportError),
        SWEEP_INTERVAL_MS,
      )
      sweep.unref?.()
    },
    async dispose(): Promise<void> {
      scheduler.stop()
      if (sweep) clearInterval(sweep)
      await headless.stopAll()
    },
    keepsRunning: (): boolean => enabled && scheduler.keepsRunning(),
    /** The menu bar's line about recipes, when any recipe runs on a schedule. */
    trayLine(): string | undefined {
      if (!enabled || !scheduler.keepsRunning()) return undefined
      const next = scheduler.status().next
      return next
        ? `Next: ${next.recipeName} · ${formatNextRun({ at: next.at }).text}`
        : 'Recipes run in the background'
    },
  }
}
