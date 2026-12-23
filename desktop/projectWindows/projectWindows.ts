import { app } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { findAgentCenterRepository } from '../../src/core/repositories/selfProject/selfProject'
import type {
  ProjectInitProgress,
  ProjectInitStep,
} from '../../src/utils/project/projectInitialization/projectInitialization'
import type { AppWindow } from '../appWindows/appWindow'
import type { WheelGlobalPage } from '../../src/modules/projectWheel/core/projectWheelTypes'
import { stopServer } from '../appWindows/releaseWindow'
import type { WindowRegistry } from '../appWindows/windowRegistry'
import { createProjectInitTracker, type ProjectInit } from '../projectInit/projectInit'
import { readProjects, registerProject } from '../projects/projects'
import { closeViews } from '../previewViews/previewViews'
import { startProjectServer } from '../startProjectServer/startProjectServer'
import { restoreWindowPin } from '../windowControls/restoreWindowPin'
import {
  clearLaunchCover,
  clearProjectTransition,
  coverUntilPainted,
  playLaunchExit,
  showProjectTransition,
  waitForAppPaint,
} from '../windowCovers/windowCovers'

export type ProjectFiles = { file: string; legacyFile: string }
export type ProjectWindows = ReturnType<typeof createProjectWindows>

/** Opening projects and the Projects screen, each in its own window. */
export function createProjectWindows(props: {
  windows: WindowRegistry
  home: string
  userData: string
  globalSettingsRoot: () => string
  projectFiles: () => ProjectFiles
  browserControlUrl: () => string | undefined
  createWindow: (props: { directory: string; projectsScreen: boolean }) => AppWindow
  refreshDockMenu: () => void
}) {
  const { windows, userData, home } = props
  const loadProject = createProjectLoader(props)

  /**
   * Open a project in its own window: focus the window that already shows it,
   * or create one. `init` reports the steps to the window that asked (the
   * Projects page) while the new window shows the loading skeleton.
   */
  async function openProjectWindow(open: {
    directory: string
    init?: ProjectInit
  }): Promise<void> {
    const existing = windows.projectWindow(open.directory)
    if (existing) {
      windows.focus(existing)
      open.init?.start('open')
      return
    }
    open.init?.start('git')
    if (!existsSync(path.join(open.directory, '.git')))
      throw new Error('Choose a Git project directory.')
    const target = props.createWindow({
      directory: open.directory,
      projectsScreen: false,
    })
    try {
      await target.queue.enqueue(() =>
        loadProject(target, open.directory, false, true, open.init),
      )
    } catch (error) {
      // A window that never loaded its project has nothing to show.
      if (!target.window.isDestroyed()) target.window.destroy()
      throw error
    }
  }

  /** Focus the Projects window, or open one. */
  async function openProjectsWindow(): Promise<void> {
    const existing = windows.projectsWindow()
    if (existing) {
      windows.focus(existing)
      return
    }
    const root = props.globalSettingsRoot()
    const target = props.createWindow({ directory: root, projectsScreen: true })
    await target.queue.enqueue(() => loadProject(target, root, true))
  }

  /** Open a global page in the shared Agent Center window. Wait for a window
   * that's already starting before navigating its own server. */
  async function openGlobalPage(page: WheelGlobalPage): Promise<void> {
    await openProjectsWindow()
    const target = windows.projectsWindow()
    if (!target) throw new Error('The Agent Center window is unavailable.')
    await target.queue.enqueue(async () => {
      if (!target.serverUrl || target.window.isDestroyed())
        throw new Error('The Agent Center window is unavailable.')
      const hash = page === 'settings' ? 'settings/ai-providers' : page
      await target.window.loadURL(`${target.serverUrl}/#/${hash}`)
      windows.focus(target)
    })
  }

  async function openRegisteredProject(open: { directory: string }): Promise<void> {
    if (
      !readProjects(props.projectFiles()).projects.some(
        (item) => item.path === open.directory && item.available,
      )
    )
      throw new Error('Project is not registered or is unavailable.')
    await openProjectWindow({ directory: open.directory })
  }

  /**
   * List the Agent Center repository on the Projects screen once, so it can be
   * opened like any project. A user who removes it is not asked again.
   */
  async function listAgentCenterProject(): Promise<void> {
    const marker = path.join(userData, 'agent-center-project-listed')
    if (existsSync(marker)) return
    const { repo } = await findAgentCenterRepository({ hostHome: home })
    if (!repo) return
    try {
      registerProject({ ...props.projectFiles(), directory: repo })
      props.refreshDockMenu()
      writeFileSync(marker, `${repo}\n`)
    } catch {
      /* Listing is a convenience; the user can still add the folder by hand. */
    }
  }

  return {
    createProjectInit,
    openProjectWindow,
    openProjectsWindow,
    openGlobalPage,
    openRegisteredProject,
    listAgentCenterProject,
  }
}

/** Sends the steps of adding or creating a project to the Projects page. */
function createProjectInit(
  target: AppWindow,
  init: {
    flow: ProjectInitProgress['flow']
    projectName: string
    steps: Omit<ProjectInitStep, 'status'>[]
  },
): ProjectInit {
  return createProjectInitTracker({
    ...init,
    send: (progress) => {
      if (!target.window.isDestroyed())
        target.window.webContents.send('project:init-progress', progress)
    },
  })
}

function createProjectLoader(props: Parameters<typeof createProjectWindows>[0]) {
  const { home, userData } = props
  /** Start the window's Agent Center server for `directory` and load its page. */
  async function loadProject(
    target: AppWindow,
    directory: string,
    isHome = false,
    preserveTransition = false,
    init?: ProjectInit,
  ): Promise<void> {
    init?.start('git')
    if (!isHome && !existsSync(path.join(directory, '.git')))
      throw new Error('Choose a Git project directory.')
    init?.start('server')
    const transition = preserveTransition
      ? showProjectTransition(target, { projectName: path.basename(directory) }).catch(
          () => undefined,
        )
      : undefined
    closeViews(target)
    await stopServer(target)
    target.project = directory
    target.projectsScreen = isHome
    restoreWindowPin({ target, userDataDirectory: app.getPath('userData') })
    const browserControlToken = isHome ? undefined : randomBytes(24).toString('hex')
    target.browserControlToken = browserControlToken
    const browserControlUrl = props.browserControlUrl()
    const started = await startProjectServer({
      home,
      userData,
      directory,
      isHome,
      globalSettingsRoot: props.globalSettingsRoot(),
      env:
        browserControlUrl && browserControlToken
          ? {
              AGENT_CENTER_BROWSER_CONTROL_URL: browserControlUrl,
              AGENT_CENTER_BROWSER_CONTROL_TOKEN: browserControlToken,
            }
          : {},
      cancelled: () => target.window.isDestroyed(),
    })
    const { server, url } = started
    target.publishingHostToken = started.hostToken
    target.server = server
    target.serverUrl = url
    const ready = await started.ready

    await transition
    if (!ready || target.window.isDestroyed()) {
      clearProjectTransition(target)
      throw new Error('Agent Center server did not start.')
    }

    init?.start('open')
    await target.launchScreen?.catch(() => undefined)
    if (!preserveTransition || !target.projectTransition)
      await coverUntilPainted(target, { home })
    try {
      await target.window.loadURL(url + (isHome ? '/#/projects' : '/#/'))
      if (target.launchCover) {
        await waitForAppPaint(target)
        await playLaunchExit(target)
      }
    } finally {
      clearLaunchCover(target)
    }
    target.window.setTitle(isHome ? 'Agent Center' : path.basename(directory))
    if (!isHome) {
      registerProject({ ...props.projectFiles(), directory })
      props.refreshDockMenu()
    }
  }

  return loadProject
}
