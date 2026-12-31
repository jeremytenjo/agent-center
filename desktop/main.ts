import { app, BrowserWindow, dialog, session, type Tray } from 'electron'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { installApplicationMenu } from './applicationMenu/applicationMenu'
import { appWindowRoutes, createAppWindow } from './appWindows/createAppWindow'
import { unloadPagesAndFlush } from './appWindows/unloadPages'
import { createWindowRegistry } from './appWindows/windowRegistry'
import { createBackgroundServices } from './backgroundServices/createBackgroundServices'
import {
  createBrowserControlServer,
  type BrowserControlView,
} from './browserControl/createBrowserControlServer/createBrowserControlServer'
import { browserHistoryRoutes } from './browserHistory/browserHistoryRoutes'
import { createPreviewSessionResolver } from './browserProfiles/createPreviewSessionResolver/createPreviewSessionResolver'
import { browserProfileRoutes } from './browserProfiles/browserProfileRoutes/browserProfileRoutes'
import { refreshDockMenu } from './buildDockMenu/refreshDockMenu'
import {
  buildIdentity,
  buildStateDirectory,
  ownsProjectWheel,
  resolveBuild,
} from './buildIdentity/buildIdentity'
import { createDatabaseUpdateAgentLauncher } from './databaseUpdateAgent/databaseUpdateAgent'
import { handoffControlRoute } from './handoffControl/handoffControl'
import { createHostLifecycle, type QuitState } from './hostLifecycle/hostLifecycle'
import { readPhoneHostUpdateStatus } from './hostUpdater/hostUpdater'
import { registerIpcRoutes } from './ipcRoutes/registerIpcRoutes'
import { startKeepAwake } from './keepAwake/startKeepAwake'
import { createLauncherSocket } from './launcherSocket/launcherSocket'
import { layoutRoutes } from './layoutStore/layoutRoutes'
import { createHostNotifications } from './notifications/hostNotifications'
import { parseLauncher, syncOpenAtLogin } from './openAtLogin/openAtLogin'
import { pendingConversationRoutes } from './personalAssistantAsk/pendingConversationRoutes'
import { previewRoutes } from './previewViews/previewRoutes'
import { focusAgentBrowserTab, openAgentBrowserTab } from './previewViews/previewPopups'
import { closeViews } from './previewViews/previewViews'
import { projectArgument } from './projectArgument/projectArgument'
import { prepareInspector } from './projectInit/prepareInspector/prepareInspector'
import { createProjectChooser } from './projects/projectChooser/projectChooser'
import { projectRoutes } from './projects/projectRoutes'
import { readProjects } from './projects/projects'
import { projectCreationRoutes } from './projects/projectCreationRoutes/projectCreationRoutes'
import { createProjectWheel } from './projectWheel/createProjectWheel/createProjectWheel'
import { createProjectWindows } from './projectWindows/projectWindows'
import { startPromoteTray } from './promoteTray/promoteTray'
import { publishingRoutes } from './publishingRoutes/publishingRoutes'
import { takeReloadWindows } from './reloadWindows/reloadWindows'
import { systemPermissionRoutes } from './systemPermissions/systemPermissions'
import { createAppTray } from './tray/createAppTray/createAppTray'
import { syncDockVisibility } from './dockVisibility/dockVisibility'
import { showTrayMenu } from './tray/showTrayMenu'
import { windowControlRoutes } from './windowControls/windowControlRoutes'
import { closeActiveTabInWindow, type AppWindow } from './appWindows/appWindow'
import { allowQuitOnShutdown, quitExits, quitForReal } from './quitPolicy/quitPolicy'

/**
 * The composition root of the Agent Center desktop host: it creates the
 * services and windows and connects them. Behavior lives in the modules it
 * imports; IPC handlers live in their modules' route tables.
 */

// An isolated launch can pass its own user data folder so it never opens the
// host's projects, settings, or provider accounts.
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
          session: projectPreviewSession(match.projectsScreen ? '' : match.project),
        }),
      focusTab: (args) => focusAgentBrowserTab(match, { tabId: args.tabId }),
      onAgentAction: (args) =>
        match.window.webContents.send('browser:agent-action', args),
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
  stopBackground: () => backgroundServices.dispose(),
})

const notifications = createHostNotifications({
  buildDirectory: __dirname,
  home,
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
  openGlobalPage: projectWindows.openGlobalPage,
  projectsContents: () => windows.projectsWindow()?.window.webContents,
  notifications: () => notifications.hub.list({ includeArchived: false, refresh: false }),
  openAtLogin: (enabled) =>
    syncOpenAtLogin({
      enabled,
      ...parseLauncher({ value: process.env.AGENT_CENTER_LAUNCHER }),
      log: path.join(userData, 'logs', 'open-at-login.log'),
      // Test runs never write the Mac's own login items.
      ...(process.env.AGENT_CENTER_TEST === '1'
        ? { launchAgents: path.join(userData, 'LaunchAgents') }
        : {}),
    }),
  reportError,
  ownsShortcut: ownsProjectWheel({ build }),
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
  notifications: {
    ...notifications.hub,
    announceLive: notifications.announceLive,
  },
  hostUpdate: {
    status: () =>
      readPhoneHostUpdateStatus({
        build,
        home,
        userData,
        phase: lifecycle.updater.phase(),
      }),
    apply: () => lifecycle.updater.update(),
  },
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
        closeActiveTabInWindow(
          windows.live().find((item) => item.window === BrowserWindow.getFocusedWindow()),
        ),
      // On macOS ⌘Q closes the windows and Agent Center keeps running in the
      // menu bar; Quit in the menu bar menu quits for real.
      quit: () =>
        process.platform === 'darwin'
          ? windows.live().forEach((item) => item.window.close())
          : app.quit(),
    })
    allowQuitOnShutdown()
    projectWheel.start()
    backgroundServices.start()
    const keepAwake = startKeepAwake({ settingsRoot: globalSettingsRoot, reportError })
    tray = createAppTray({
      home,
      build,
      onOpen: () =>
        void showTrayMenu({
          tray: tray!,
          current: windows.recentProject(),
          projects: registeredProjects(),
          background: backgroundServices.trayLine(),
          personalRoot: globalSettingsRoot(),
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
        ...windowControlRoutes({
          userDataDirectory: buildState,
          onReloadHost: (window) => void lifecycle.reloadHost({ window }),
        }),
        ...layoutRoutes({
          stateDirectory: buildState,
          userData,
          liveTargets: windows.live,
        }),
        ...publishingRoutes,
        handoffControlRoute,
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
        ...projectCreationRoutes({ projectFiles, onCreated: refreshDock }),
        ...pendingConversationRoutes({
          openProjectsWindow,
          projectsWindow: windows.projectsWindow,
          databaseAgent,
        }),
        ...lifecycle.routes,
        ...browserHistoryRoutes({ userData }),
        ...browserProfileRoutes({ userData, liveTargets: windows.live, closeViews }),
        ...previewRoutes({ previewSession: projectPreviewSession }),
        ...systemPermissionRoutes,
        ...keepAwake.routes,
        ...projectWheel.routes,
        ...backgroundServices.routes,
      ],
    })
    registerIpcRoutes(projectWheel.overlay)
    notifications.startPolling()
    await projectWindows.listAgentCenterProject()
    await openStartupWindows()
    syncDockVisibility({ windowCount: windows.live().length })
    await lifecycle.updater.start()
  })
}

app.on('before-quit', (event) => {
  // Every quit but the menu bar's keeps Agent Center running there.
  if (app.isReady() && !quitExits()) {
    event.preventDefault()
    return windows.live().forEach((item) => item.window.close())
  }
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
    unloadPagesAndFlush({
      targets: windows.live(),
      sessions: [session.defaultSession, ...previewSessions],
    }),
  ]).finally(() => app.quit())
})
process.on('SIGTERM', quitForReal)
app.on('activate', () => {
  if (!app.isReady()) return
  const target = windows.recent()
  if (target) windows.focus(target)
  else void openProjectsWindow().catch(reportError)
})
// Each window stops its own server when it closes. With every window closed
// Agent Center keeps running in the menu bar without a Dock icon; the tray,
// the wheel or opening the app again brings a window back.
app.on('window-all-closed', () => undefined)
