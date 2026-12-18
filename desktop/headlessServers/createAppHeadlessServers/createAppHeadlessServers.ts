import { runningAgentCount } from '../../hostUpdater/hostUpdater'
import {
  startProjectServer,
  stopProjectServer,
} from '../../startProjectServer/startProjectServer'
import { createHeadlessServers } from '../headlessServers'

const SWEEP_INTERVAL_MS = 60_000

/**
 * Shared pool of windowless project servers for the desktop host (phone access
 * and the recipe scheduler). One server per project, stopped once idle and no
 * agent is running there.
 */
export function createAppHeadlessServers(props: {
  home: string
  userData: string
  settingsRoot: () => string
  reportError: (error: unknown) => void
}) {
  const headless = createHeadlessServers({
    start: async (directory) => {
      const globalRoot = props.settingsRoot()
      const started = await startProjectServer({
        home: props.home,
        userData: props.userData,
        directory,
        isHome: directory === globalRoot,
        globalSettingsRoot: globalRoot,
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
  let sweep: NodeJS.Timeout | undefined
  const ensureSweep = (): void => {
    if (sweep) return
    sweep = setInterval(
      () => void headless.sweep().catch(props.reportError),
      SWEEP_INTERVAL_MS,
    )
    sweep.unref?.()
  }
  return {
    urlFor(directory: string) {
      ensureSweep()
      return headless.urlFor(directory)
    },
    holdStream: headless.holdStream,
    async dispose(): Promise<void> {
      if (sweep) clearInterval(sweep)
      sweep = undefined
      await headless.stopAll().catch(() => undefined)
    },
  }
}

export type AppHeadlessServers = ReturnType<typeof createAppHeadlessServers>
