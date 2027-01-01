import { app, dialog, session, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { appRoute } from '../appWindows/appWindow'
import { releasePage, stopServer } from '../appWindows/releaseWindow'
import type { WindowRegistry } from '../appWindows/windowRegistry'
import type { resolveBuild } from '../buildIdentity/buildIdentity'
import {
  hostReloadExitCode,
  hostRestartExitCode,
  rollbackHostSnapshot,
} from '../hostSnapshot/hostSnapshot'
import {
  createHostUpdater,
  readHostView,
  runningAgentReason,
} from '../hostUpdater/hostUpdater'
import { readProjects } from '../projects/projects'
import type { ProjectFiles } from '../projectWindows/projectWindows'
import { saveReloadWindows } from '../reloadWindows/reloadWindows'
import { unloadPagesAndFlush } from '../appWindows/unloadPages'
import { saveWindowFrames } from '../windowControls/windowFramePreferences'

/** Whether Agent Center is quitting, and whether its sessions are already flushing. */
export type QuitState = { quitting: boolean; sessionFlushStarted: boolean }

/**
 * Restarting, reloading and updating Agent Center itself. A restart flushes
 * the web sessions and stops every project server first; desktop/start.ts
 * starts Electron again from the exit code.
 */
export function createHostLifecycle(props: {
  build: ReturnType<typeof resolveBuild>['build']
  home: string
  userData: string
  /** This build's Electron state, where the windows to reopen are saved. */
  buildState: string
  windows: WindowRegistry
  projectFiles: () => ProjectFiles
  previewSessions: Set<Electron.Session>
  quit: QuitState
  /**
   * Stops what runs without a window (headless project servers, phone access,
   * the scheduler). `app.exit` skips `before-quit`, which stops them on a quit.
   */
  stopBackground: () => Promise<void>
}) {
  const { build, home, userData, windows, quit } = props

  /** Why restarting now would cut off work: an agent still running in a project. */
  function agentsBusy(): string | null {
    return runningAgentReason({
      roots: [
        ...readProjects(props.projectFiles()).projects.map((item) => item.path),
        ...windows
          .live()
          .filter((item) => !item.projectsScreen)
          .map((item) => item.project),
      ],
    })
  }

  /** Restart into the current snapshot, or reload in the same mode. */
  function scheduleHostRestart(
    restart: { exit: 'restart' | 'reload' } = { exit: 'restart' },
  ): void {
    setTimeout(() => {
      quit.quitting = true
      quit.sessionFlushStarted = true
      // `app.exit` skips the windows' `close` handlers, which save their frames.
      saveWindowFrames({ windows: windows.live().map((item) => item.window) })
      void unloadPagesAndFlush({
        targets: windows.live(),
        sessions: [session.defaultSession, ...props.previewSessions],
      })
        .catch(() => undefined)
        .then(() => windows.live().forEach(releasePage))
        .then(() =>
          Promise.all([
            ...windows.all().map((item) => stopServer(item)),
            props.stopBackground().catch(() => undefined),
          ]),
        )
        .finally(() => {
          if (restart.exit === 'restart') {
            app.exit(hostRestartExitCode)
            return
          }
          // desktop/start.ts starts Electron again in the same mode; without it, relaunch.
          if (process.env.AGENT_CENTER_SUPERVISED === '1') {
            app.exit(hostReloadExitCode)
            return
          }
          app.relaunch()
          app.exit(0)
        })
    }, 300)
  }

  /** Restarts into the current snapshot (or the checkout); the open project windows come back. */
  function restartWithWindows(): void {
    try {
      saveReloadWindows({
        userData: props.buildState,
        projects: windows
          .live()
          .filter((item) => !item.projectsScreen && item.project)
          .map((item) => item.project),
      })
    } catch {
      // Without the list, Agent Center opens the Projects window as usual.
    }
    scheduleHostRestart({ exit: 'reload' })
  }

  /**
   * Reload restarts all of Agent Center, including the project servers, so code,
   * dependency and server changes load. A snapshot first moves to the latest
   * local main; running from source picks up the checkout as it is. The open
   * project windows come back after the restart.
   */
  async function reloadHost(reload: { window: BrowserWindow }): Promise<void> {
    const busy = agentsBusy()
    if (busy) {
      const answer = await dialog.showMessageBox(reload.window, {
        type: 'warning',
        message: 'Restart Agent Center?',
        detail: busy + '\n\nRestarting stops the running agents.',
        buttons: ['Cancel', 'Restart'],
        defaultId: 0,
        cancelId: 0,
      })
      if (answer.response !== 1) return
    }
    restartWithWindows()
  }

  const updater = createHostUpdater({
    build,
    home,
    userData,
    busy: agentsBusy,
    restart: () => restartWithWindows(),
  })

  const routes = [
    appRoute({
      channel: 'host:status',
      mode: 'invoke',
      sender: 'window',
      handle: ({ target }) =>
        readHostView({ build, home, userData, target, update: updater.phase() }),
    }),
    appRoute({
      channel: 'host:update',
      mode: 'invoke',
      sender: 'window',
      args: [z.unknown()],
      handle: async ({ args: [selection] }) => {
        // Prepared in the background; Agent Center restarts into it once idle.
        await updater.update(selection)
      },
    }),
    appRoute({
      channel: 'host:rollback',
      mode: 'invoke',
      sender: 'window',
      handle: async () => {
        const state = await rollbackHostSnapshot({
          userData,
          busy: async () => agentsBusy(),
        })
        // Agent Center Preview runs from the checkout; only Agent Center switches.
        if (build === 'everyday') scheduleHostRestart()
        return state
      },
    }),
  ]

  return { updater, agentsBusy, reloadHost, routes }
}
