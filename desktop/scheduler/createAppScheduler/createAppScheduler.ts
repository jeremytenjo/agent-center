import { dailyContentSource } from '../dailyContentSource/dailyContentSource'
import { formatNextRun } from '../../../src/modules/jobs/core/formatNextRun/formatNextRun'
import type { AgentCenterBuild } from '../../buildIdentity/buildIdentity'
import type { AppHeadlessServers } from '../../headlessServers/createAppHeadlessServers/createAppHeadlessServers'
import { jobSource } from '../jobSource/jobSource'
import { publishingSource } from '../publishingSource/publishingSource'
import { scheduledAgentSource } from '../scheduledAgentSource/scheduledAgentSource'
import { createScheduler, schedulerEnabled } from '../scheduler'

/**
 * Agent Center's background scheduler with its sources: Personal Assistant
 * jobs, scheduled Content Studio posts, agent publishing plans and project
 * Scheduled agents. Fires through the open window's
 * server for a directory when present, or the shared windowless server pool
 * otherwise. Off in Agent Center Preview unless AGENT_CENTER_SCHEDULER=1.
 */
export function createAppScheduler(props: {
  build: AgentCenterBuild
  globalRoot: () => string
  projects: () => { path: string; available: boolean }[]
  /** The open window's server for a directory, with the host token it was started with. */
  windowServer: (
    directory: string,
  ) => { serverUrl?: string; publishingHostToken?: string } | undefined
  /** Shared windowless server pool when no window is open for a directory. */
  headless: Pick<AppHeadlessServers, 'urlFor'>
  reportError: (error: unknown) => void
}) {
  const { enabled } = schedulerEnabled({ build: props.build, env: process.env })
  const scheduler = createScheduler({
    sources: [
      dailyContentSource({
        projects: props.projects,
        globalRoot: props.globalRoot,
        reportError: props.reportError,
      }),
      jobSource({ globalRoot: props.globalRoot }),
      publishingSource({ projects: props.projects, globalRoot: props.globalRoot }),
      scheduledAgentSource({ projects: props.projects }),
    ],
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
    /** The menu bar's line about scheduled work, when anything is scheduled. */
    trayLine(): string | undefined {
      const status = scheduler.status()
      if (!enabled || !status.active) return undefined
      return status.next
        ? `Next: ${status.next.label} · ${formatNextRun({ at: status.next.at }).text}`
        : 'Schedules run in the background'
    },
  }
}
