import { formatNextRun } from '../../../src/modules/jobs/core'
import type { AgentCenterBuild } from '../../buildIdentity/buildIdentity'
import type { AppHeadlessServers } from '../../headlessServers/createAppHeadlessServers/createAppHeadlessServers'
import { createJobScheduler, jobSchedulerEnabled } from '../jobScheduler'

/**
 * Agent Center's global Personal Assistant job scheduler. Fires through the
 * open Homepage window's server when present, or the shared windowless server
 * pool otherwise. Off in Agent Center Preview unless AGENT_CENTER_JOB_SCHEDULER=1.
 */
export function createAppJobScheduler(props: {
  build: AgentCenterBuild
  globalRoot: () => string
  /** The open window's server for a directory, with the host token it was started with. */
  windowServer: (
    directory: string,
  ) => { serverUrl?: string; publishingHostToken?: string } | undefined
  /** Shared windowless server pool when no Homepage window is open. */
  headless: Pick<AppHeadlessServers, 'urlFor'>
  reportError: (error: unknown) => void
}) {
  const { enabled } = jobSchedulerEnabled({ build: props.build, env: process.env })
  const scheduler = createJobScheduler({
    globalRoot: props.globalRoot,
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
    /** The menu bar's line about jobs, when any job runs on a schedule. */
    trayLine(): string | undefined {
      if (!enabled || !scheduler.keepsRunning()) return undefined
      const next = scheduler.status().next
      return next
        ? `Next: ${next.jobName} · ${formatNextRun({ at: next.at }).text}`
        : 'Jobs run in the background'
    },
  }
}
