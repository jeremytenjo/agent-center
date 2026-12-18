import type { AppHeadlessServers } from '../../headlessServers/createAppHeadlessServers/createAppHeadlessServers'
import type { AgentCenterBuild } from '../../buildIdentity/buildIdentity'
import { formatNextRun } from '../../../src/modules/recipes/core'
import { createRecipeScheduler, recipeSchedulerEnabled } from '../recipeScheduler'

/**
 * Agent Center's recipe scheduler. A project with an open window fires through
 * that window's server; any other uses the shared windowless server pool. In
 * Agent Center Preview it stays off unless AGENT_CENTER_RECIPE_SCHEDULER=1.
 */
export function createAppRecipeScheduler(props: {
  build: AgentCenterBuild
  projects: () => { name: string; path: string; available: boolean }[]
  /** The open window's server for a project, with the host token it was started with. */
  windowServer: (
    directory: string,
  ) => { serverUrl?: string; publishingHostToken?: string } | undefined
  /** Shared windowless project servers for projects without an open window. */
  headless: Pick<AppHeadlessServers, 'urlFor'>
  reportError: (error: unknown) => void
}) {
  const { enabled } = recipeSchedulerEnabled({ build: props.build, env: process.env })
  const scheduler = createRecipeScheduler({
    projects: props.projects,
    serverFor: async (directory) => {
      const window = props.windowServer(directory)
      if (window?.serverUrl && window.publishingHostToken)
        return { url: window.serverUrl, hostToken: window.publishingHostToken }
      return props.headless.urlFor(directory)
    },
    reportError: props.reportError,
  })
  return {
    start(): void {
      if (!enabled) return
      scheduler.start()
    },
    async dispose(): Promise<void> {
      scheduler.stop()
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
