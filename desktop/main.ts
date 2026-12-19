import { app, BrowserWindow, dialog, ipcMain, session, type Tray } from 'electron'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { installApplicationMenu } from './applicationMenu/applicationMenu'
import { appWindowRoutes, createAppWindow } from './appWindows/createAppWindow'
import { createWindowRegistry } from './appWindows/windowRegistry'
import { createBackgroundServices } from './backgroundServices/createBackgroundServices'
import {
  createBrowserControlServer,
  type BrowserControlView,
} from './browserControl/createBrowserControlServer/createBrowserControlServer'
import { browserHistoryRoutes } from './browserHistory/browserHistoryRoutes'
import { createPreviewSessionResolver } from './browserProfiles/createPreviewSessionResolver/createPreviewSessionResolver'
import { registerBrowserProfileIpc } from './browserProfiles/registerBrowserProfileIpc/registerBrowserProfileIpc'
import { refreshDockMenu } from './buildDockMenu/refreshDockMenu'
import {
  buildIdentity,
  buildStateDirectory,
  resolveBuild,
} from './buildIdentity/buildIdentity'
import { createDatabaseUpdateAgentLauncher } from './databaseUpdateAgent/databaseUpdateAgent'
import { registerHandoffControl } from './handoffControl/handoffControl'
import { createHostLifecycle, type QuitState } from './hostLifecycle/hostLifecycle'
import { registerIpcRoutes } from './ipcRoutes/registerIpcRoutes'
import { registerKeepAwake } from './keepAwake/registerKeepAwake'
import { createLauncherSocket } from './launcherSocket/launcherSocket'
import { layoutRoutes } from './layoutStore/layoutRoutes'
import { createHostNotifications } from './notifications/hostNotifications'
import { parseLauncher, syncOpenAtLogin } from './openAtLogin/openAtLogin'
import { registerPendingConversations } from './personalAssistantAsk/registerPendingConversations'
import { previewRoutes } from './previewViews/previewRoutes'
import { openAgentBrowserTab } from './previewViews/previewPopups'
import { closeViews } from './previewViews/previewViews'
import { projectArgument } from './projectArgument/projectArgument'
import { prepareInspector } from './projectInit/prepareInspector/prepareInspector'
import { createProjectChooser } from './projects/projectChooser/projectChooser'
import { projectRoutes } from './projects/projectRoutes'
import { readProjects } from './projects/projects'
import { registerProjectCreation } from './projects/registerProjectCreation/registerProjectCreation'
import { createProjectWheel } from './projectWheel/createProjectWheel/createProjectWheel'
import { createProjectWindows } from './projectWindows/projectWindows'
import { startPromoteTray } from './promoteTray/promoteTray'
import { publishingConfirmRoute } from './publishingIpc/publishingConfirm'
import { registerPublishingIpc } from './publishingIpc/publishingIpc'
import { takeReloadWindows } from './reloadWindows/reloadWindows'
import { flushWebSession } from './sessionPersistence/sessionPersistence'
import { registerSystemPermissionHandlers } from './systemPermissions/systemPermissions'
import { createAppTray } from './tray/createAppTray/createAppTray'
import { showTrayMenu } from './tray/showTrayMenu'
import { registerWindowControls } from './windowControls/registerWindowControls'
import type { AppWindow } from './appWindows/appWindow'

/**
 * The composition root of the Agent Center desktop host: it creates the
 * services and windows and connects them. Behavior lives in the modules it
 * imports; IPC handlers live in their modules' route tables.
 */

// An Electron Preview of Agent Center runs with its own user data folder, so it
// never opens the host's projects, settings, or provider accounts.
const userData = process.env.AGENT_CENTER_USER_DATA || app.getPath('userData')
const home = path.resolve(__dirname, '../..')
// Agent Center Preview and Agent Center share `userData` (database, projects,
// settings) but keep Electron's own state apart, so both can run at once.
const { build } = resolveBuild({ home, userData })
const buildState = buildStateDirectory({ build, userData }).directory
app.setName(buildIdentity({ build, home }).appName)
mkdirSync(buildState, { recursive: true })
app.setPath('userData', buildState)

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) app.quit()

/** The Agent Center global provider accounts, the default for every project. */
function globalSettingsRoot(): string {
  const root = path.join(userData, 'global-settings', 'Agent Center')
  mkdirSync(root, { recursive: true, mode: 0o700 })
  return root
}
function projectFiles() {
  return {
    file: path.join(userData, 'projects.json'),
    legacyFile: path.join(userData, 'project.json'),
  }
}
const registeredProjects = () => readProjects(projectFiles()).projects

function reportError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  const parent = windows.recent()?.window
  return parent
    ? dialog.showMessageBox(parent, { type: 'error', message })
    : dialog.showMessageBox({ type: 'error', message })
}

const windows = createWindowRegistry()
const quit: QuitState = { quitting: false, sessionFlushStarted: false }
let tray: Tray | undefined
let browserControlUrl: string | undefined

const { resolve: projectPreviewSession, sessions: previewSessions } =
  createPreviewSessionResolver({
    userData,
    liveOwners: windows.live,
    // Code Inspector asks the preview's dev server to open a file; open it in
    // Agent Center instead, even when the dev server started outside the app.
    onInspectFile: (owner, request) => {
      if (!owner.serverUrl) return
      void fetch(`${owner.serverUrl}/api/inspector/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(3000),
      }).catch(() => undefined)
    },
  })

const browserControlServer = createBrowserControlServer({
  resolveWindow: (props) => {
    const match = windows
      .live()
      .find(
        (item) => item.browserControlToken && item.browserControlToken === props.token,
      )
    if (!match) return undefined
    return {
      views: match.views as unknown as Map<string, BrowserControlView>,
      isDestroyed: () => match.window.isDestroyed(),
      openTab: (args) =>
        openAgentBrowserTab(match, {
          url: args.url,
          session: projectPreviewSession(match.project),
        }),
    }
  },
})

const refreshDock = () =>
  refreshDockMenu({
    projects: registeredProjects(),
    openProjectWindow: (directory) => projectWindows.openProjectWindow({ directory }),
    openProjectsWindow: () => projectWindows.openProjectsWindow(),
    reportError,
  })

const projectWindows = createProjectWindows({
  windows,
  home,
  userData,
  globalSettingsRoot,
  projectFiles,
  browserControlUrl: () => browserControlUrl,
  createWindow: (props) =>
    createAppWindow({
      ...props,
      windows,
      home,
      preloadPath: path.join(__dirname, 'preload.cjs'),
      isQuitting: () => quit.quitting,
    }),
  refreshDockMenu: refreshDock,
})
const { openProjectWindow, openProjectsWindow, openRegisteredProject } = projectWindows

const lifecycle = createHostLifecycle({
  build,
  home,
  userData,
  buildState,
  windows,
  projectFiles,
  previewSessions,
  quit,
})

const notifications = createHostNotifications({
  buildDirectory: __dirname,
  windows,
  projects: () =>
    registeredProjects()
      .filter((item) => item.available)
      .map((item) => ({ name: item.name, path: item.path })),
  isRegisteredProject: (directory) =>
    registeredProjects().some((entry) => entry.path === directory),
  emailRoot: globalSettingsRoot,
  tray: () => tray,
  onChange: () => projectWheel.refresh(),
  onFresh: (items) => backgroundServices.phoneAccess.announce(items),
  openProjectWindow: (directory) => openProjectWindow({ directory }),
  openProjectsWindow,
})

const databaseAgent = createDatabaseUpdateAgentLauncher({
  build,
  home,
  openProject: async (directory) => {
    await openProjectWindow({ directory })
    return windows.projectWindow(directory)?.serverUrl
  },
  notify: (directory) =>
    windows.projectWindow(directory)?.window.webContents.send('conversations:pending'),
})
const launcherSocket = createLauncherSocket({
  userData: buildState,
  openProject: openRegisteredProject,
  openProjects: openProjectsWindow,
})
const projectChooser = createProjectChooser<AppWindow>({
  showOpenDialog: async (window) => {
    const picked = await dialog.showOpenDialog(window, {
      title: 'Open project',
      properties: ['openDirectory'],
    })
    return picked.canceled ? null : (picked.filePaths[0] ?? null)
  },
  createProjectInit: projectWindows.createProjectInit,
  openProjectWindow,
  projectWindow: windows.projectWindow,
  prepareInspector,
})
const projectWheel = createProjectWheel<AppWindow>({
  buildDirectory: __dirname,
  settingsRoot: globalSettingsRoot,
  projects: registeredProjects,
  findWindow: windows.projectWindow,
  focusWindow: windows.focus,
  launchProject: (directory) => openProjectWindow({ directory }),
  openProjects: openProjectsWindow,
  projectsContents: () => windows.projectsWindow()?.window.webContents,
  notifications: () => notifications.hub.list({ includeArchived: false, refresh: false }),
  isAppWindow: (sender) => Boolean(windows.windowFor(sender)),
  openAtLogin: (enabled) =>
    syncOpenAtLogin({
      enabled,
      ...parseLauncher({ value: process.env.AGENT_CENTER_LAUNCHER }),
      log: path.join(userData, 'logs', 'open-at-login.log'),
    }),
  reportError,
})
const backgroundServices = createBackgroundServices({
  build,
  buildDirectory: __dirname,
  home,
  userData,
  settingsRoot: globalSettingsRoot,
  projects: registeredProjects,
  windowServer: (directory) =>
    directory === globalSettingsRoot()
      ? windows.projectsWindow()
      : windows.projectWindow(directory),
  windowOf: (sender) => windows.windowFor(sender)?.window,
  reportError,
})

/** Reopens what was open before a Reload, or the Projects window. */
async function openStartupWindows(): Promise<void> {
  try {
    const requestedProject = projectArgument({ argv: process.argv })
    const reloaded = takeReloadWindows({ userData: buildState }).projects
    if (requestedProject) await openRegisteredProject({ directory: requestedProject })
    else
      for (const directory of reloaded)
        await openRegisteredProject({ directory }).catch(() => undefined)
    // A login item starts with --hidden: only the menu bar and the wheel.
    if (!windows.live().length && !process.argv.includes('--hidden'))
      await openProjectsWindow()
  } catch (error) {
    // A project that cannot open still leaves the Projects window.
    await openProjectsWindow().catch(() => undefined)
    await reportError(error)
  }
}

if (hasSingleInstanceLock) {
  app.on('second-instance', (_event, argv) => {
    const directory = projectArgument({ argv })
    void (directory ? openRegisteredProject({ directory }) : openProjectsWindow()).catch(
      reportError,
    )
  })
  app.whenReady().then(async () => {
    // Opt-in renderer accessibility so macOS AX automation (agent-device,
    // VoiceOver-style tooling) can read the React UI.
    if (process.env.AGENT_CENTER_ACCESSIBILITY === '1')
      app.setAccessibilitySupportEnabled(true)
    // The Dock icon comes from the app bundle (see desktop/start.ts). Setting it
    // here from a PNG would replace the system-shaped icon with a legacy one.
    if (process.platform === 'darwin') refreshDock()
    browserControlUrl = await browserControlServer
      .start()
      .then((started) => started.url)
      .catch(() => undefined)
    await launcherSocket.start().catch(() => undefined)
    installApplicationMenu({
      appName: app.getName(),
      openProjects: () => void openProjectsWindow().catch(reportError),
      closeActiveTab: () =>
        windows
          .live()
          .find((item) => item.window === BrowserWindow.getFocusedWindow())
          ?.window.webContents.send('app:close-active-tab'),
      // With the wheel on, ⌘Q closes the windows and keeps the shortcut alive.
      quit: () =>
        projectWheel.keepsRunning() || backgroundServices.keepsRunning()
          ? windows.live().forEach((item) => item.window.close())
          : app.quit(),
    })
    registerSystemPermissionHandlers()
    registerHandoffControl({ appFrame: windows.appFrame })
    projectWheel.start()
    backgroundServices.start()
    registerKeepAwake({
      settingsRoot: globalSettingsRoot,
      isAppWindow: (sender) => Boolean(windows.windowFor(sender)),
      reportError,
    })
    registerWindowControls({
      windowOf: (sender) => windows.windowFor(sender),
      userDataDirectory: app.getPath('userData'),
      onReloadHost: (window) => void lifecycle.reloadHost({ window }),
    })
    tray = createAppTray({
      home,
      build,
      onOpen: () =>
        void showTrayMenu({
          tray: tray!,
          current: windows.recentProject(),
          projects: registeredProjects(),
          background: backgroundServices.trayLine(),
          openProjectsWindow,
          openProjectWindow: (directory) => openProjectWindow({ directory }),
          reportError,
        }),
    })
    startPromoteTray({
      host: { build, home, userData, phase: () => lifecycle.updater.phase() },
      open: () => {
        const target = windows.recent()
        if (!target) return void openProjectsWindow().catch(reportError)
        windows.focus(target)
        target.window.webContents.send('host:open-promotion')
      },
    })
    registerIpcRoutes({
      senders: windows.senders,
      routes: [
        ...appWindowRoutes,
        ...layoutRoutes({ stateDirectory: buildState, userData }),
        publishingConfirmRoute,
        ...notifications.routes,
        ...projectRoutes({
          projectFiles,
          refreshDockMenu: refreshDock,
          focusWindow: windows.focus,
          openProjectWindow,
          openProjectsWindow,
          chooseProject: (target) => projectChooser.chooseProject(target),
          initGitAndOpen: (target) => projectChooser.initGitAndOpen(target),
        }),
        ...lifecycle.routes,
        ...browserHistoryRoutes({ userData }),
        ...previewRoutes({ previewSession: projectPreviewSession }),
      ],
    })
    registerPublishingIpc({ appFrame: windows.appFrame })
    notifications.startPolling()
    registerPendingConversations({
      ipcMain,
      windowFor: windows.windowFor,
      openProjectsWindow,
      projectsWindow: windows.projectsWindow,
      databaseAgent,
    })
    registerProjectCreation({
      windowFor: (event) => windows.appFrame(event)?.window,
      projectFiles,
      onCreated: refreshDock,
    })
    registerBrowserProfileIpc({
      userData,
      targetOf: windows.appFrame,
      liveTargets: windows.live,
      closeViews,
    })
    await projectWindows.listAgentCenterProject()
    await openStartupWindows()
    await lifecycle.updater.start()
  })
}

app.on('before-quit', (event) => {
  quit.quitting = true
  if (quit.sessionFlushStarted || !app.isReady()) return
  quit.sessionFlushStarted = true
  event.preventDefault()
  lifecycle.updater.stop()
  projectWheel.dispose()
  void Promise.all([
    backgroundServices.dispose(),
    launcherSocket.close(),
    browserControlServer.close(),
    ...[session.defaultSession, ...previewSessions].map((current) =>
      flushWebSession({ session: current }),
    ),
  ]).finally(() => app.quit())
})
process.on('SIGTERM', () => app.quit())
app.on('activate', () => {
  if (!app.isReady()) return
  const target = windows.recent()
  if (target) windows.focus(target)
  else void openProjectsWindow().catch(reportError)
})
// Each window stops its own server when it closes. With every window closed
// Agent Center keeps running in the menu bar; the tray or Dock opens it again.
app.on('window-all-closed', () => undefined)
