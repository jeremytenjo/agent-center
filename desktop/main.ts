import {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  dialog,
  shell,
  session,
  Tray,
  Menu,
  nativeImage,
  Notification,
  utilityProcess,
} from 'electron'
import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { buildTrayMenu, trayCountTitle } from './tray/tray'
import { readInspectorRequest } from './inspectorRequest/inspectorRequest'
import { projectTransitionHtml } from './projectTransition/projectTransition'
import { readPreviewPopupAction } from './previewPopup/previewPopup'
import { browserFavoritesPath } from './browserFavoritesPath/browserFavoritesPath'
import { readPreviewHistoryShortcut } from './previewHistoryShortcut/previewHistoryShortcut'
import {
  isAppHistoryUrl,
  readAppHistoryShortcut,
} from './appHistoryShortcut/appHistoryShortcut'
import {
  flushWebSession,
  persistExistingSessionCookies,
  watchSessionCookies,
} from './sessionPersistence/sessionPersistence'
import {
  CREATE_PROJECT_STEPS,
  readProjects,
  registerProject,
  createProject,
  setProjectLogoPattern,
  setProjectLogoPath,
  setProjectPinned,
  removeProject,
} from './projects/projects'
import { prepareProjectSettings } from './projects/projectSettings'
import {
  waitingInspectorSteps,
  type ProjectInitProgress,
  type ProjectInitStep,
} from '../src/lib/projectInitialization/projectInitialization'
import { createProjectInitTracker, type ProjectInit } from './projectInit/projectInit'
import { createNotificationHub } from './notifications/notifications'
import type { HostNotification } from './notifications/notificationProtocol'
import {
  hostRestartExitCode,
  hostStatus,
  rollbackHostSnapshot,
  updateHostSnapshot,
} from './hostSnapshot/hostSnapshot'
import {
  findAgentCenterRepository,
  isHostRepository,
} from '../src/core/repositories/selfProject/selfProject'
import {
  createProjectSwitchQueue,
  projectIsolation,
} from './projects/projectIsolation/projectIsolation'
import {
  readWindowPreferences,
  writeWindowPreferences,
} from './windowPreferences/windowPreferences'

// An Electron Preview of Agent Center runs with its own user data folder, so it
// never opens the host's projects, settings, or provider accounts.
const userData = process.env.AGENT_CENTER_USER_DATA || app.getPath('userData')
app.setName('Agent Center')
app.setPath('userData', userData)

const home = path.resolve(__dirname, '../..')
let window: BrowserWindow
let server: ChildProcess | undefined
let project = ''
/**
 * The Projects screen is a state, not a path: the Agent Center repository the
 * host comes from can also be open as an ordinary project.
 */
let projectsScreen = false
let serverUrl: string | undefined
let tray: Tray
let isQuitting = false
let sessionFlushStarted = false
let appEditableFocus = false
const views = new Map<string, WebContentsView>()
/**
 * Pages opened with `window.open` (OAuth popups) wait here, keyed by the new
 * tab's panel id, until the renderer adds the tab and adopts the view.
 */
const pendingPopups = new Map<string, WebContentsView>()
const POPUP_ADOPT_TIMEOUT_MS = 15_000
let projectTransition: WebContentsView | undefined
let projectTransitionTimer: ReturnType<typeof setTimeout> | undefined
/**
 * Code Inspector asks its dev server to launch the editor with a request shaped
 * like `/?file=<absolute path>&line=<n>&column=<n>`. Intercept that request from
 * preview views so inspected files open in Agent Center even when the preview's
 * dev server was started outside the app.
 */
async function openInspectedFile(props: {
  file: string
  line?: number
  column?: number
}): Promise<void> {
  if (!serverUrl) return
  await fetch(`${serverUrl}/api/inspector/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(props),
    signal: AbortSignal.timeout(3000),
  }).catch(() => undefined)
}

function clearProjectTransition() {
  if (projectTransitionTimer) clearTimeout(projectTransitionTimer)
  projectTransitionTimer = undefined
  if (!projectTransition) return
  window.contentView.removeChildView(projectTransition)
  projectTransition.webContents.close()
  projectTransition = undefined
}
async function showProjectTransition(props: { projectName: string }) {
  clearProjectTransition()
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const html = projectTransitionHtml({
    projectName: props.projectName,
    platform: process.platform,
  })
  try {
    await view.webContents.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
    )
    const bounds = window.getContentBounds()
    view.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height })
    window.contentView.addChildView(view)
    projectTransition = view
    projectTransitionTimer = setTimeout(clearProjectTransition, 15000)
  } catch (error) {
    view.webContents.close()
    throw error
  }
}
const previewEmulations = new Map<string, { width: number; height: number }>()

function applyPreviewEmulation(id: string, view: WebContentsView): void {
  const emulation = previewEmulations.get(id)
  if (!emulation) {
    view.webContents.disableDeviceEmulation()
    return
  }
  const bounds = view.getBounds()
  const width = Math.round(emulation.width)
  const height = Math.round(emulation.height)
  view.webContents.enableDeviceEmulation({
    screenPosition: 'desktop',
    screenSize: { width, height },
    viewPosition: {
      x: Math.max(0, Math.round((bounds.width - width) / 2)),
      y: 0,
    },
    deviceScaleFactor: 1,
    viewSize: { width, height },
    scale: 1,
  })
}

function showPreviewPageMenu(
  id: string,
  view: WebContentsView,
  selection?: string,
): void {
  const content = view.webContents
  const notify = (action: string) => {
    if (window && !window.isDestroyed())
      window.webContents.send('preview:menu-action', { id, action })
  }
  const external = () => {
    const target = content.getURL()
    if (target && /^https?:/i.test(target)) void shell.openExternal(target)
  }
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Copy',
      accelerator: 'CmdOrCtrl+C',
      registerAccelerator: false,
      enabled: selection === undefined || Boolean(selection.trim()),
      click: () => content.copy(),
    },
    { type: 'separator' },
    { label: 'New Tab', click: () => notify('new-tab') },
    { type: 'separator' },
    {
      label: 'Zoom In',
      accelerator: 'CmdOrCtrl+Plus',
      registerAccelerator: false,
      click: () => changePreviewZoom(content, 'in'),
    },
    {
      label: 'Zoom Out',
      accelerator: 'CmdOrCtrl+-',
      registerAccelerator: false,
      click: () => changePreviewZoom(content, 'out'),
    },
    {
      label: 'Reset Zoom',
      accelerator: 'CmdOrCtrl+0',
      registerAccelerator: false,
      click: () => changePreviewZoom(content, 'reset'),
    },
    { type: 'separator' },
    {
      label: 'Find in Page',
      accelerator: 'CmdOrCtrl+F',
      registerAccelerator: false,
      click: () => notify('find'),
    },
    { label: 'Add to Chat', enabled: false },
    { label: 'Device Emulation', click: () => notify('device-emulation') },
    { label: 'Open in External Browser', click: external },
    { type: 'separator' },
    { label: 'History', enabled: false },
    {
      label: 'Add to Favorites',
      accelerator: 'CmdOrCtrl+D',
      registerAccelerator: false,
      enabled: /^https?:/i.test(content.getURL()),
      click: () => notify('add-favorite'),
    },
    { label: 'Site Permissions', enabled: false },
    { label: 'Clear Storage (Global)', click: () => notify('clear-storage') },
    { type: 'separator' },
    { label: 'Browser Settings', enabled: false },
  ]
  Menu.buildFromTemplate(template).popup({ window })
}

function togglePreviewDevTools(content: Electron.WebContents): void {
  if (content.isDevToolsOpened()) content.closeDevTools()
  else content.openDevTools({ mode: 'right' })
}

function changePreviewZoom(
  content: Electron.WebContents,
  action: 'in' | 'out' | 'reset',
): void {
  const level =
    action === 'reset' ? 0 : content.getZoomLevel() + (action === 'in' ? 0.5 : -0.5)
  content.setZoomLevel(Math.max(-5, Math.min(5, level)))
}

type BrowserHistoryEntry = {
  url: string
  title: string
  favicon?: string
  visitedAt: number
}

function browserHistoryPath(): string {
  return projectIsolation({ userData, project }).historyFile
}

function readBrowserFavorites(): BrowserHistoryEntry[] {
  try {
    const value: unknown = JSON.parse(
      readFileSync(browserFavoritesPath({ userData, project }), 'utf8'),
    )
    if (!Array.isArray(value)) return []
    return value
      .map(normalizeBrowserHistoryEntry)
      .filter((entry): entry is BrowserHistoryEntry => Boolean(entry))
      .slice(0, 150)
  } catch {
    return []
  }
}

function normalizeBrowserHistoryEntry(value: unknown): BrowserHistoryEntry | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  if (typeof entry.url !== 'string' || typeof entry.title !== 'string') return null
  let url: URL
  try {
    url = new URL(entry.url)
  } catch {
    return null
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    return null
  let favicon: string | undefined
  if (typeof entry.favicon === 'string' && entry.favicon.length <= 262144) {
    try {
      const parsed = new URL(entry.favicon)
      if (
        (['http:', 'https:'].includes(parsed.protocol) && entry.favicon.length <= 2000) ||
        (parsed.protocol === 'data:' &&
          (entry.favicon.length <= 2000 ||
            /^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(entry.favicon)))
      )
        favicon = entry.favicon
    } catch {
      /* Ignore malformed favicons. */
    }
  }
  const visitedAt = Number(entry.visitedAt)
  return {
    url: url.href,
    title: entry.title.trim().slice(0, 500) || url.hostname,
    ...(favicon ? { favicon } : {}),
    visitedAt: Number.isFinite(visitedAt) ? visitedAt : Date.now(),
  }
}

function mergeBrowserHistory(
  current: BrowserHistoryEntry[],
  incoming: BrowserHistoryEntry[],
): BrowserHistoryEntry[] {
  const merged = new Map<string, BrowserHistoryEntry>()
  for (const entry of [...current, ...incoming]) {
    const existing = merged.get(entry.url)
    if (!existing) {
      merged.set(entry.url, entry)
      continue
    }
    const hostname = new URL(entry.url).hostname
    const title =
      entry.title && entry.title !== hostname
        ? entry.title
        : existing.title || entry.title
    if (entry.visitedAt >= existing.visitedAt) {
      merged.set(entry.url, {
        ...existing,
        ...entry,
        title,
        favicon: entry.favicon ?? existing.favicon,
      })
    } else {
      merged.set(entry.url, { ...existing, title })
    }
  }
  return [...merged.values()]
    .sort((left, right) => right.visitedAt - left.visitedAt)
    .slice(0, 150)
}

function readBrowserHistory(): BrowserHistoryEntry[] {
  try {
    const value: unknown = JSON.parse(readFileSync(browserHistoryPath(), 'utf8'))
    if (!Array.isArray(value)) return []
    return mergeBrowserHistory(
      [],
      value
        .map(normalizeBrowserHistoryEntry)
        .filter((entry): entry is BrowserHistoryEntry => Boolean(entry)),
    )
  } catch {
    return []
  }
}

function writeBrowserHistory(entries: BrowserHistoryEntry[]): void {
  try {
    mkdirSync(path.dirname(browserHistoryPath()), { recursive: true })
    writeFileSync(browserHistoryPath(), JSON.stringify(entries.slice(0, 150)), 'utf8')
  } catch {
    /* History remains available for this session. */
  }
}

function sendPreviewState(id: string, view: WebContentsView): void {
  if (views.get(id) !== view || !window || window.isDestroyed()) return
  const content = view.webContents
  const history = content.navigationHistory
  const index = history.getActiveIndex()
  const length = history.length()
  window.webContents.send('preview:state', {
    id,
    url: content.getURL(),
    canGoBack: index > 0,
    canGoForward: index < length - 1,
    loading: content.isLoading(),
    devToolsOpen: content.isDevToolsOpened(),
  })
}
const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) app.quit()
else
  app.on('second-instance', (_event, argv) => {
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    const directory = projectArgument({ argv })
    if (directory && directory !== project)
      void openRegisteredProject({ directory }).catch((error) =>
        dialog.showMessageBox(window, {
          type: 'error',
          message: error instanceof Error ? error.message : String(error),
        }),
      )
  })

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = createServer()
    socket.on('error', reject)
    socket.listen(0, '127.0.0.1', () => {
      const port = (socket.address() as import('node:net').AddressInfo).port
      socket.close(() => resolve(port))
    })
  })
}
function closeViews() {
  views.forEach((view) => {
    window.contentView.removeChildView(view)
    view.webContents.close()
  })
  views.clear()
}
async function stopServer() {
  const child = server
  const url = serverUrl
  server = undefined
  serverUrl = undefined
  if (url) {
    try {
      await fetch(url + '/api/desktop/shutdown', {
        method: 'POST',
        signal: AbortSignal.timeout(1000),
      })
    } catch {}
  }
  if (child && child.pid && child.exitCode === null) {
    try {
      process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGTERM')
    } catch {}
  }
}
const projectSwitch = createProjectSwitchQueue()

/** A notification the user opened for a project that is still loading. */
let pendingNotification: HostNotification | undefined
const notificationHub = createNotificationHub({
  worker: () => {
    const child = utilityProcess.fork(
      path.join(__dirname, 'notificationWorker.cjs'),
      [],
      {
        serviceName: 'Agent Center notifications',
        env: { ...process.env, AC_FEATURE_ID: '' },
      },
    )
    return {
      postMessage: (message) => child.postMessage(message),
      onMessage: (listener) => child.on('message', listener),
      onExit: (listener) => child.once('exit', listener),
    }
  },
  projects: () =>
    readProjects(projectFiles())
      .projects.filter((item) => item.available)
      .map((item) => ({ name: item.name, path: item.path })),
  currentProject: () => (project && !projectsScreen ? project : undefined),
  shouldAnnounce: () => !window || window.isDestroyed() || !window.isFocused(),
  announce: (item) => {
    if (!Notification.isSupported()) return
    const notification = new Notification({
      title: item.title,
      subtitle: item.projectName,
      ...(item.body ? { body: item.body } : {}),
    })
    notification.on('click', () => void openHostNotification(item).catch(() => undefined))
    notification.show()
  },
  onChange: () => {
    if (window && !window.isDestroyed()) window.webContents.send('notifications:changed')
  },
  onUnreadCount: (count) => {
    // The menu bar shows the unread count beside the Agent Center icon.
    tray?.setTitle(trayCountTitle({ count }), { fontType: 'monospacedDigit' })
    tray?.setToolTip(
      count > 0
        ? `Agent Center · ${count} unread notification${count === 1 ? '' : 's'}`
        : 'Agent Center',
    )
  },
})

/** Show a notification's agent, switching to its project first when needed. */
async function openHostNotification(item: HostNotification): Promise<void> {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }
  if (item.projectPath === project && !projectsScreen) {
    window.webContents.send('notifications:open', item)
    return
  }
  if (
    !readProjects(projectFiles()).projects.some(
      (entry) => entry.path === item.projectPath,
    )
  )
    throw new Error('Project is not registered.')
  pendingNotification = item
  await openProject(item.projectPath, false, true)
}

/** Sends the steps of adding or creating a project to the Projects page. */
function createProjectInit(props: {
  flow: ProjectInitProgress['flow']
  projectName: string
  steps: Omit<ProjectInitStep, 'status'>[]
}): ProjectInit {
  return createProjectInitTracker({
    ...props,
    send: (progress) => {
      if (!window.isDestroyed()) window.webContents.send('project:init-progress', progress)
    },
  })
}

function openProject(
  directory: string,
  isHome = false,
  preserveTransition = false,
  init?: ProjectInit,
): Promise<void> {
  return projectSwitch.enqueue(() =>
    switchProject(directory, isHome, preserveTransition, init),
  )
}

/**
 * Ask the new project's server to detect its framework and prepare inspect
 * element. It never blocks opening the project: a failure becomes a warning.
 */
async function prepareInspector(props: { url: string; init: ProjectInit }) {
  props.init.start('framework')
  try {
    const response = await fetch(`${props.url}/api/project/inspector/setup`, {
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error(`The project server answered ${response.status}.`)
    const { steps } = (await response.json()) as { steps: ProjectInitStep[] }
    props.init.update(steps)
  } catch (error) {
    props.init.update([
      { id: 'framework', label: 'Detect framework', status: 'skipped' },
      {
        id: 'inspector',
        label: 'Prepare inspect element',
        status: 'warning',
        detail: `Not prepared: ${error instanceof Error ? error.message : String(error)}. It is set up when the preview starts.`,
      },
    ])
  }
}

async function switchProject(
  directory: string,
  isHome = false,
  preserveTransition = false,
  init?: ProjectInit,
) {
  init?.start('git')
  if (!isHome && !existsSync(path.join(directory, '.git')))
    throw new Error('Choose a Git project directory.')
  init?.start('server')
  const settingsRoot = prepareProjectSettings({ userData, directory }).root
  if (preserveTransition)
    await showProjectTransition({
      projectName: path.basename(directory),
    }).catch(() => undefined)
  closeViews()
  await stopServer()
  project = directory
  projectsScreen = isHome
  const port = await freePort()
  server = spawn(
    process.execPath,
    [
      path.join(home, 'node_modules/vite/bin/vite.js'),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: home,
      detached: process.platform !== 'win32',
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        AC_ROOT: directory,
        AGENT_CENTER_HOME: home,
        AGENT_CENTER_DESKTOP: '1',
        AGENT_CENTER_SETTINGS_ROOT: settingsRoot,
        AGENT_CENTER_GLOBAL_SETTINGS_ROOT: globalSettingsRoot(),
        AGENT_CENTER_PROJECT_SETTINGS_DIR: path.join(userData, 'project-settings'),
        AGENT_CENTER_PROVIDER_SCOPE: isHome ? 'global' : 'project',
      },
      stdio: 'inherit',
    },
  )
  const url = `http://127.0.0.1:${port}`
  serverUrl = url
  for (let count = 0; count < 100; count++) {
    if (server.exitCode !== null) {
      if (preserveTransition) clearProjectTransition()
      throw new Error('Agent Center server stopped during startup.')
    }
    try {
      if ((await fetch(`${url}/api/health`)).ok) {
        if (init) await prepareInspector({ url, init })
        init?.start('open')
        await window.loadURL(url + (isHome ? '/#/projects' : '/#/'))
        if (!isHome) registerProject({ ...projectFiles(), directory })
        return
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  if (preserveTransition) clearProjectTransition()
  throw new Error('Agent Center server did not start.')
}
/** What the title bar needs to offer host updates on the Agent Center project. */
async function readHostView() {
  const { repo } = await findAgentCenterRepository({ hostHome: home })
  if (!repo)
    return {
      available: false as const,
      isHostProject: false,
      runningFromSnapshot: false,
    }
  const status = await hostStatus({ repo, userData })
  return {
    available: true as const,
    repo,
    runningFromSnapshot: status.current?.path === home,
    isHostProject:
      Boolean(project) &&
      !projectsScreen &&
      (await isHostRepository({ root: project, hostHome: home })),
    current: status.current,
    previous: status.previous,
    latestCommit: status.latestCommit,
    behind: status.behind,
    updateAvailable: status.updateAvailable,
  }
}

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Updating or rolling back restarts the host, which would cut off a running
 * agent. Agent runs keep a journal under `.agent-center/agent-runtime/`; any
 * journal still starting or running with a live owner means wait.
 */
async function runningAgentReason(): Promise<string | null> {
  const roots = new Set([
    ...readProjects(projectFiles()).projects.map((item) => item.path),
    ...(project ? [project] : []),
  ])
  for (const root of roots) {
    const directory = path.join(root, '.agent-center', 'agent-runtime')
    let files: string[] = []
    try {
      files = readdirSync(directory).filter((file) => file.endsWith('.json'))
    } catch {
      continue
    }
    for (const file of files) {
      try {
        const journal = JSON.parse(readFileSync(path.join(directory, file), 'utf8')) as {
          status?: string
          ownerPid?: number
        }
        if (
          (journal.status === 'starting' || journal.status === 'running') &&
          Number.isInteger(journal.ownerPid) &&
          pidAlive(Number(journal.ownerPid))
        )
          return `An agent is still running in ${path.basename(root)}. Wait for it to finish before updating Agent Center.`
      } catch {
        /* An unreadable journal is not a running agent. */
      }
    }
  }
  return null
}

/**
 * Restart into the current snapshot: desktop/start.ts starts Electron again
 * when it exits with hostRestartExitCode.
 */
function scheduleHostRestart(): void {
  setTimeout(() => {
    isQuitting = true
    sessionFlushStarted = true
    closeViews()
    clearProjectTransition()
    void Promise.all(
      [session.defaultSession, ...previewSessions].map((current) =>
        flushWebSession({ session: current }),
      ),
    )
      .catch(() => undefined)
      .then(() => stopServer())
      .finally(() => app.exit(hostRestartExitCode))
  }, 300)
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
    registerProject({ ...projectFiles(), directory: repo })
    writeFileSync(marker, `${repo}\n`)
  } catch {
    /* Listing is a convenience; the user can still add the folder by hand. */
  }
}

/** The Agent Center global provider accounts, the default for every project. */
function globalSettingsRoot(): string {
  const root = path.join(userData, 'global-settings', 'Agent Center')
  mkdirSync(root, { recursive: true, mode: 0o700 })
  return root
}
function projectFiles() {
  return {
    file: path.join(app.getPath('userData'), 'projects.json'),
    legacyFile: path.join(app.getPath('userData'), 'project.json'),
  }
}
function projectArgument(props: { argv: string[] }): string | undefined {
  const index = props.argv.indexOf('--project')
  return index < 0 ? undefined : props.argv[index + 1]
}
async function openRegisteredProject(props: { directory: string }) {
  if (
    !readProjects(projectFiles()).projects.some(
      (item) => item.path === props.directory && item.available,
    )
  )
    throw new Error('Project is not registered or is unavailable.')
  await openProject(props.directory)
}
async function chooseProject() {
  const result = await dialog.showOpenDialog(window, {
    title: 'Open project',
    properties: ['openDirectory'],
  })
  const directory = result.filePaths[0]
  if (result.canceled || !directory) return
  // On the Projects page the progress list stays in view while the project
  // initializes; elsewhere the skeleton transition covers the old project.
  const init = projectsScreen
    ? createProjectInit({
        flow: 'add',
        projectName: path.basename(directory),
        steps: [
          { id: 'git', label: 'Check Git repository' },
          { id: 'server', label: 'Start project server' },
          { id: 'framework', label: 'Detect framework' },
          { id: 'inspector', label: 'Prepare inspect element' },
          { id: 'open', label: 'Open project' },
        ],
      })
    : undefined
  try {
    await openProject(directory, false, !init, init)
    init?.finish()
  } catch (error) {
    init?.fail(error)
    throw error
  }
}
async function showTrayMenu() {
  let previews = []
  if (serverUrl) {
    try {
      const response = await fetch(serverUrl + '/api/desktop/previews', {
        signal: AbortSignal.timeout(1000),
      })
      if (response.ok) previews = (await response.json()).previews
    } catch {}
  }
  const report = (error: unknown) =>
    dialog.showMessageBox(window, {
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    })
  const items = buildTrayMenu({
    projects: readProjects(projectFiles()).projects,
    previews,
    currentProject: project && !projectsScreen ? path.basename(project) : undefined,
    serverRunning: Boolean(
      server && server.exitCode === null && server.signalCode === null,
    ),
    serverPort: serverUrl ? new URL(serverUrl).port : undefined,
    showWindow: () => {
      window.show()
      window.focus()
    },
    openProject: (directory) => {
      window.show()
      window.focus()
      if (directory !== project) void openProject(directory, false, true).catch(report)
    },
    controlPreview: (key, action) => {
      if (!serverUrl) return
      void fetch(serverUrl + '/api/desktop/previews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, action }),
      })
        .then((response) => {
          if (!response.ok) throw new Error('Could not change the preview server.')
          return response.json()
        })
        .catch(report)
    },
    quit: () => app.quit(),
  })
  tray.popUpContextMenu(Menu.buildFromTemplate(items))
}

function installApplicationMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => {
            if (window && !window.isDestroyed())
              window.webContents.send('app:close-active-tab')
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        ...(isMac
          ? [
              { role: 'zoom' as const },
              { type: 'separator' as const },
              { role: 'front' as const },
            ]
          : []),
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

const previewSessions = new Set<Electron.Session>()

function projectPreviewSession(): Electron.Session {
  const webSession = session.fromPartition(
    projectIsolation({ userData, project }).previewPartition,
  )
  if (previewSessions.has(webSession)) return webSession
  previewSessions.add(webSession)
  // Keep Electron's own user agent and request headers, like VS Code's
  // integrated browser. Claiming to be Chrome while the client hints say
  // otherwise is the mismatch Google's sign-in rejects.
  watchSessionCookies({ session: webSession })
  void persistExistingSessionCookies({ session: webSession }).catch(() => undefined)
  webSession.webRequest.onBeforeRequest(
    {
      urls: ['http://127.0.0.1:*/*', 'http://localhost:*/*'],
      types: ['xhr', 'image'],
    },
    (details, callback) => {
      if (details.resourceType !== 'xhr' && details.resourceType !== 'image') {
        callback({ cancel: false })
        return
      }
      const previewView = [...views.values()].some(
        (view) => view.webContents.id === details.webContentsId,
      )
      if (!previewView) {
        callback({ cancel: false })
        return
      }
      const request = readInspectorRequest({ url: details.url }).request
      if (!request) {
        callback({ cancel: false })
        return
      }
      callback({ cancel: true })
      void openInspectedFile(request)
    },
  )
  return webSession
}

if (hasSingleInstanceLock)
  app.whenReady().then(async () => {
    // Opt-in renderer accessibility so macOS AX automation (agent-device,
    // VoiceOver-style tooling) can read the React UI.
    if (process.env.AGENT_CENTER_ACCESSIBILITY === '1')
      app.setAccessibilitySupportEnabled(true)
    if (process.platform === 'darwin')
      app.dock?.setIcon(path.join(home, 'public', 'agent-center-logo.png'))
    window = new BrowserWindow({
      width: 1440,
      height: 900,
      alwaysOnTop: readWindowPreferences({ directory: app.getPath('userData') })
        .alwaysOnTop,
      ...(process.platform === 'darwin'
        ? {
            titleBarStyle: 'hiddenInset' as const,
            trafficLightPosition: { x: 14, y: 9 },
          }
        : {}),
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    })
    installApplicationMenu()
    window.on('resize', () => {
      if (!projectTransition) return
      const bounds = window.getContentBounds()
      projectTransition.setBounds({
        x: 0,
        y: 0,
        width: bounds.width,
        height: bounds.height,
      })
    })
    window.webContents.on('context-menu', (_event, params) => {
      const template: Electron.MenuItemConstructorOptions[] = []
      if (params.isEditable) {
        template.push(
          { role: 'undo', enabled: params.editFlags.canUndo },
          { role: 'redo', enabled: params.editFlags.canRedo },
          { type: 'separator' },
          { role: 'cut', enabled: params.editFlags.canCut },
          { role: 'copy', enabled: params.editFlags.canCopy },
          { role: 'paste', enabled: params.editFlags.canPaste },
          { role: 'selectAll', enabled: params.editFlags.canSelectAll },
        )
      } else if (params.selectionText.trim()) {
        template.push(
          { role: 'copy', enabled: params.editFlags.canCopy },
          { role: 'selectAll', enabled: params.editFlags.canSelectAll },
        )
      }
      if (template.length) Menu.buildFromTemplate(template).popup({ window })
    })
    ipcMain.handle('window:toggle-always-on-top', (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid window')
      const pinned = !window.isAlwaysOnTop()
      window.setAlwaysOnTop(pinned)
      const actual = window.isAlwaysOnTop()
      try {
        writeWindowPreferences({
          directory: app.getPath('userData'),
          alwaysOnTop: actual,
        })
      } catch (error) {
        window.setAlwaysOnTop(!pinned)
        throw error
      }
      return actual
    })
    ipcMain.handle('window:is-always-on-top', (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid window')
      return window.isAlwaysOnTop()
    })
    /**
     * Code Inspector opens the source line while the click still belongs to the
     * preview or another window. Focus the app window and its web contents so
     * the editor can take the caret the inspector just revealed.
     */
    ipcMain.on('window:focus', (event) => {
      if (event.sender !== window.webContents) return
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
      window.webContents.focus()
    })
    ipcMain.on(
      'window:title-menu',
      (event, props?: { pinned?: boolean; agentsOpen?: boolean }) => {
        if (event.sender !== window.webContents) return
        const menu = Menu.buildFromTemplate([
          // Only shown where the page has an agents sidebar to toggle.
          ...(typeof props?.agentsOpen === 'boolean'
            ? [
                {
                  label: props.agentsOpen ? 'Hide Agents Sidebar' : 'Show Agents Sidebar',
                  // The renderer owns ⌘B; this only displays the shortcut.
                  accelerator: 'CmdOrCtrl+B',
                  registerAccelerator: false,
                  click: () =>
                    window.webContents.send('window:title-menu-action', 'toggle-agents'),
                },
                { type: 'separator' as const },
              ]
            : []),
          ...(props?.pinned
            ? []
            : [
                {
                  label: 'Pin to Top',
                  click: () =>
                    window.webContents.send('window:title-menu-action', 'toggle-pin'),
                },
                { type: 'separator' as const },
              ]),
          { label: 'Reload', click: () => window.webContents.reload() },
        ])
        menu.popup({ window })
      },
    )
    ipcMain.on('app:editable-focus', (event, editable) => {
      if (event.sender === window.webContents) appEditableFocus = editable === true
    })
    window.webContents.on('before-input-event', (event, input) => {
      const action = readAppHistoryShortcut({
        key: input.key,
        meta: input.meta,
        shift: input.shift,
        alt: input.alt,
        editableFocus: appEditableFocus,
      }).action
      if (!action) return
      event.preventDefault()
      const history = window.webContents.navigationHistory
      const index = history.getActiveIndex()
      const entry = history.getEntryAtIndex(action === 'back' ? index - 1 : index + 1)
      if (!entry?.url || !serverUrl) return
      if (!isAppHistoryUrl({ url: entry.url, appUrl: serverUrl })) return
      if (action === 'back') history.goBack()
      else history.goForward()
    })
    const trayIcon = nativeImage
      .createFromPath(path.join(home, 'public', 'agent-center-logo.png'))
      .resize({ width: 18, height: 18 })
    tray = new Tray(trayIcon)
    tray.setToolTip('Agent Center')
    tray.on('click', () => {
      void showTrayMenu()
    })
    tray.on('right-click', () => {
      void showTrayMenu()
    })
    const layoutPath = (
      scope: 'preview' | 'workspace' | 'sections' | 'terminal',
      workspaceId?: string,
    ) =>
      path.join(
        app.getPath('userData'),
        `layout-${scope === 'workspace' ? 'workspace-' : scope === 'sections' ? 'sections-' : scope === 'terminal' ? 'terminal-' : ''}${createHash(
          'sha256',
        )
          .update(project)
          .update(workspaceId && workspaceId !== 'main' ? `\0${workspaceId}` : '')
          .digest('hex')}.json`,
      )
    const layoutScope = (
      value: unknown,
    ): 'preview' | 'workspace' | 'sections' | 'terminal' =>
      (typeof value === 'object' && value !== null
        ? (value as { scope?: unknown }).scope
        : value) === 'workspace'
        ? 'workspace'
        : (typeof value === 'object' && value !== null
              ? (value as { scope?: unknown }).scope
              : value) === 'sections'
          ? 'sections'
          : (typeof value === 'object' && value !== null
                ? (value as { scope?: unknown }).scope
                : value) === 'terminal'
            ? 'terminal'
            : 'preview'
    const layoutWorkspace = (value: unknown): string | undefined =>
      typeof value === 'object' &&
      value !== null &&
      typeof (value as { workspaceId?: unknown }).workspaceId === 'string'
        ? (value as { workspaceId: string }).workspaceId.slice(0, 128)
        : undefined
    ipcMain.handle('layout:load', (event, scope) => {
      if (
        event.sender !== window.webContents ||
        !project ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        throw new Error('Project is switching.')
      try {
        return JSON.parse(
          readFileSync(layoutPath(layoutScope(scope), layoutWorkspace(scope)), 'utf8'),
        )
      } catch {
        return null
      }
    })
    ipcMain.handle('layout:save', (event, layout, scope) => {
      if (
        event.sender !== window.webContents ||
        !project ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        throw new Error('Project is switching.')
      const data = JSON.stringify(layout)
      if (data.length > 1000000) throw new Error('Layout is too large')
      writeFileSync(layoutPath(layoutScope(scope), layoutWorkspace(scope)), data)
    })
    ipcMain.handle('notifications:list', (event, props: unknown) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      const options = (props ?? {}) as {
        includeArchived?: unknown
        refresh?: unknown
      }
      return notificationHub.list({
        includeArchived: options.includeArchived === true,
        refresh: options.refresh === true,
      })
    })
    ipcMain.handle('notifications:archive', (event, props: unknown) => {
      const options = (props ?? {}) as { archived?: unknown; items?: unknown }
      const items = Array.isArray(options.items) ? options.items : undefined
      if (
        event.sender !== window.webContents ||
        typeof options.archived !== 'boolean' ||
        (options.items !== undefined && !items) ||
        items?.some(
          (item) =>
            !item || typeof item.projectPath !== 'string' || typeof item.id !== 'string',
        )
      )
        throw new Error('Invalid notification archive request.')
      return notificationHub.archive({
        archived: options.archived,
        ...(items
          ? {
              items: items.map((item: { projectPath: string; id: string }) => ({
                projectPath: item.projectPath,
                id: item.id,
              })),
            }
          : {}),
      })
    })
    ipcMain.handle('notifications:open', (event, item: unknown) => {
      const candidate = item as Partial<HostNotification> | null
      if (
        event.sender !== window.webContents ||
        !candidate ||
        typeof candidate.projectPath !== 'string' ||
        typeof candidate.id !== 'string' ||
        typeof candidate.featureId !== 'string'
      )
        throw new Error('Invalid notification.')
      return openHostNotification(candidate as HostNotification)
    })
    ipcMain.handle('notifications:take-pending', (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      const item = pendingNotification
      if (!item || item.projectPath !== project || projectsScreen) return null
      pendingNotification = undefined
      return item
    })
    void notificationHub.poll().catch(() => undefined)
    setInterval(() => void notificationHub.poll().catch(() => undefined), 30_000)
    ipcMain.handle('project:list', (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      return readProjects(projectFiles())
    })
    ipcMain.handle('project:set-pinned', (event, directory: unknown, pinned: unknown) => {
      if (
        event.sender !== window.webContents ||
        typeof directory !== 'string' ||
        typeof pinned !== 'boolean'
      )
        throw new Error('Invalid project pin request.')
      return setProjectPinned({ ...projectFiles(), directory, pinned })
    })
    ipcMain.handle('project:set-logo-pattern', (event, pattern: unknown) => {
      if (event.sender !== window.webContents || !project || typeof pattern !== 'string')
        throw new Error('Invalid project logo pattern.')
      return setProjectLogoPattern({
        ...projectFiles(),
        directory: project,
        pattern,
      })
    })
    ipcMain.handle('project:set-logo-path', async (event, logoPath: unknown) => {
      if (event.sender !== window.webContents || !project || typeof logoPath !== 'string')
        throw new Error('Invalid project logo path.')
      return setProjectLogoPath({
        ...projectFiles(),
        directory: project,
        logoPath,
      })
    })
    ipcMain.handle('project:reveal', async (event) => {
      if (event.sender !== window.webContents || !project || projectsScreen)
        throw new Error('Open a project before showing its folder.')
      const error = await shell.openPath(project)
      if (error) throw new Error(error)
    })
    ipcMain.handle('project:remove', async (event) => {
      if (event.sender !== window.webContents || !project || projectsScreen)
        throw new Error('Open a project before removing it.')
      const result = removeProject({ ...projectFiles(), directory: project })
      await openProject(home, true)
      return result
    })
    ipcMain.handle('host:status', async (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      return readHostView()
    })
    ipcMain.handle('host:update', async (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      const { repo } = await findAgentCenterRepository({ hostHome: home })
      if (!repo) throw new Error('Agent Center is not running from a git checkout.')
      const state = await updateHostSnapshot({
        repo,
        userData,
        busy: runningAgentReason,
      })
      scheduleHostRestart()
      return state
    })
    ipcMain.handle('host:rollback', async (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      const state = await rollbackHostSnapshot({
        userData,
        busy: runningAgentReason,
      })
      scheduleHostRestart()
      return state
    })
    ipcMain.handle('project:home', async (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      await openProject(home, true)
    })
    ipcMain.handle('project:open', async (event, directory) => {
      if (
        event.sender !== window.webContents ||
        !readProjects(projectFiles()).projects.some((item) => item.path === directory)
      )
        throw new Error('Project is not registered.')
      await openProject(directory, false, true)
    })
    ipcMain.on('project:home-ready', (event) => {
      if (event.sender === window.webContents) clearProjectTransition()
    })
    ipcMain.handle('project:create', async (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      const result = await dialog.showSaveDialog(window, {
        title: 'Create project',
        buttonLabel: 'Create project',
        nameFieldLabel: 'Project name',
        defaultPath: path.join(app.getPath('documents'), 'new-project'),
      })
      if (result.canceled || !result.filePath) return null
      const inspector = waitingInspectorSteps().steps
      const init = createProjectInit({
        flow: 'create',
        projectName: path.basename(result.filePath),
        steps: [
          ...CREATE_PROJECT_STEPS,
          { id: 'register', label: 'Add to Agent Center' },
          ...inspector,
        ],
      })
      try {
        const created = createProject({
          ...projectFiles(),
          directory: result.filePath,
          onStep: (id) => init.start(id),
        })
        init.start('register')
        // A new project has no framework yet; its preview sets up inspect
        // element once the project adds Vite, Next.js, or Expo.
        init.start('framework')
        init.update(inspector)
        init.finish()
        return created
      } catch (error) {
        init.fail(error)
        throw error
      }
    })
    ipcMain.handle('project:choose', async (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      await chooseProject()
    })
    ipcMain.handle('browser-history:load', (event) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        throw new Error('Project is switching.')
      return { entries: readBrowserHistory() }
    })
    ipcMain.on('preview:page-menu', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      const view = views.get(props.id)
      if (!view) return
      showPreviewPageMenu(props.id, view)
    })
    ipcMain.handle('preview:capture', async (event, id) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof id !== 'string'
      )
        throw new Error('Invalid sender')
      const view = views.get(id)
      if (!view) return ''
      const image = await view.webContents.capturePage()
      return image.isEmpty() ? '' : image.toDataURL()
    })
    ipcMain.handle('browser-history:record', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        throw new Error('Project is switching.')
      const entry = normalizeBrowserHistoryEntry(
        (props as { entry?: unknown } | undefined)?.entry,
      )
      if (!entry) throw new Error('Invalid history entry')
      writeBrowserHistory(mergeBrowserHistory(readBrowserHistory(), [entry]))
      return null
    })
    ipcMain.handle('browser-favorites:load', (event) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        throw new Error('Project is switching.')
      return { entries: readBrowserFavorites() }
    })
    ipcMain.handle('browser-favorites:set', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        throw new Error('Project is switching.')
      const entry = normalizeBrowserHistoryEntry(props?.entry)
      if (!entry || typeof props?.favorite !== 'boolean')
        throw new Error('Invalid favorite')
      const entries = readBrowserFavorites()
      const index = entries.findIndex((item) => item.url === entry.url)
      if (props.favorite && index >= 0) entries[index] = entry
      else if (props.favorite) entries.push(entry)
      else if (index >= 0) entries.splice(index, 1)
      if (entries.length > 150) throw new Error('Favorite limit reached')
      const file = browserFavoritesPath({ userData, project })
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(entries), 'utf8')
      return { entries }
    })
    ipcMain.handle('preview:create', async (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props.id !== 'string'
      )
        throw new Error('Invalid preview')
      const url = new URL(props.url)
      if (url.href !== 'about:blank' && !['http:', 'https:'].includes(url.protocol))
        throw new Error('Preview must use an HTTP or HTTPS URL')
      let view = views.get(props.id)
      const retained = Boolean(view)
      const popupKey = view
        ? undefined
        : [...pendingPopups.keys()].find((key) => props.id.endsWith(`-${key}`))
      const adopted = popupKey ? pendingPopups.get(popupKey) : undefined
      if (popupKey) pendingPopups.delete(popupKey)
      if (!view) {
        view =
          adopted && !adopted.webContents.isDestroyed()
            ? adopted
            : new WebContentsView({
                webPreferences: {
                  session: projectPreviewSession(),
                  nodeIntegration: false,
                  contextIsolation: true,
                  sandbox: true,
                },
              })
        view.webContents.on('context-menu', (_event, params) => {
          showPreviewPageMenu(props.id, view!, params.selectionText)
        })
        view.webContents.on('before-input-event', (event, input) => {
          if (input.type !== 'keyDown') return
          if (
            input.alt &&
            !input.meta &&
            !input.control &&
            !input.shift &&
            input.code === 'KeyA'
          ) {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:open-npm-scripts-request', {
              id: props.id,
            })
            return
          }
          if (input.alt) return
          const historyShortcut = readPreviewHistoryShortcut({
            key: input.key,
            meta: input.meta,
            shift: input.shift,
            alt: input.alt,
          }).action
          if (historyShortcut) {
            const history = view?.webContents.navigationHistory
            const canNavigate =
              historyShortcut === 'back'
                ? Boolean(history?.canGoBack())
                : Boolean(history?.canGoForward())
            if (!canNavigate) return
            event.preventDefault()
            if (historyShortcut === 'back') history?.goBack()
            else history?.goForward()
            return
          }
          const key = input.key.toLowerCase()
          if (key === 'f12') {
            event.preventDefault()
            togglePreviewDevTools(view!.webContents)
            return
          }
          const modifier = input.meta || input.control
          if (!modifier) return
          if (key === 'r' && !input.shift) {
            event.preventDefault()
            view?.webContents.reload()
            return
          }
          if (key === 'tab') {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:cycle-section-tab', {
              direction: input.shift ? 'previous' : 'next',
            })
            return
          }
          if (key === 'f') {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:find-request', { id: props.id })
            return
          }
          if (key === 'l' && !input.shift) {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:focus-address', { id: props.id })
            return
          }
          if (key === 'p' && !input.shift) {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:open-file-search-request')
            return
          }
          if (key === 't' && input.shift) {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:reopen-closed-tab')
            return
          }
          if (key === 't' && !input.shift) {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:new-tab-request', {
              id: props.id,
            })
            return
          }
          if (key === 'w' && !input.shift) {
            event.preventDefault()
            window.webContents.focus()
            window.webContents.send('preview:close-tab-request', {
              id: props.id,
            })
            return
          }
          if (key === '=' || key === '+' || key === 'add') {
            event.preventDefault()
            changePreviewZoom(view!.webContents, 'in')
            return
          }
          if (key === '-' || key === 'subtract') {
            event.preventDefault()
            changePreviewZoom(view!.webContents, 'out')
            return
          }
          if (key === '0') {
            event.preventDefault()
            changePreviewZoom(view!.webContents, 'reset')
          }
        })
        views.set(props.id, view)
        window.contentView.addChildView(view)
        const preview = view
        // A page that closes itself (an OAuth popup after sign-in) closes its tab.
        view.webContents.once('destroyed', () => {
          if (views.get(props.id) !== preview) return
          views.delete(props.id)
          previewEmulations.delete(props.id)
          if (!window.isDestroyed()) {
            window.contentView.removeChildView(preview)
            window.webContents.send('preview:closed', { id: props.id })
          }
        })
        const sendMetadata = (metadata: { title?: string; favicon?: string }) => {
          if (views.get(props.id) === preview && !window.isDestroyed())
            window.webContents.send('preview:metadata', {
              id: props.id,
              ...metadata,
            })
        }
        const sendState = () => sendPreviewState(props.id, preview)
        view.webContents.on('did-start-loading', sendState)
        view.webContents.on('did-stop-loading', sendState)
        view.webContents.on('did-navigate', sendState)
        view.webContents.on('did-navigate-in-page', sendState)
        view.webContents.on('did-fail-load', sendState)
        view.webContents.on('devtools-opened', sendState)
        view.webContents.on('devtools-closed', sendState)
        view.webContents.on('page-title-updated', (_event, title) =>
          sendMetadata({ title }),
        )
        view.webContents.on('page-favicon-updated', (_event, favicons) =>
          sendMetadata({ favicon: favicons[0] ?? '' }),
        )
        view.webContents.on('did-navigate', (_event, target) => {
          try {
            sendMetadata({ favicon: new URL('/favicon.ico', target).href })
          } catch {
            sendMetadata({ favicon: '' })
          }
        })
        view.webContents.setWindowOpenHandler(({ url: target, disposition }) => {
          const action = readPreviewPopupAction({
            url: target,
            disposition,
          }).action
          if (action === 'external') void shell.openExternal(target)
          if (action !== 'tab') return { action: 'deny' }
          // Like VS Code's integrated browser: the popup becomes an in-app tab
          // that keeps its `window.opener`, so OAuth can post back and close it.
          return {
            action: 'allow',
            outlivesOpener: true,
            createWindow: (options) => {
              const panelId = randomUUID()
              const popup = new WebContentsView({
                webPreferences: {
                  session: projectPreviewSession(),
                  nodeIntegration: false,
                  contextIsolation: true,
                  sandbox: true,
                },
                // Electron passes the popup's own contents here; typed loosely upstream.
                ...((options as Electron.WebContentsViewConstructorOptions).webContents
                  ? {
                      webContents: (options as Electron.WebContentsViewConstructorOptions)
                        .webContents,
                    }
                  : {}),
              })
              pendingPopups.set(panelId, popup)
              setTimeout(() => {
                if (pendingPopups.get(panelId) !== popup) return
                pendingPopups.delete(panelId)
                if (!popup.webContents.isDestroyed()) popup.webContents.close()
              }, POPUP_ADOPT_TIMEOUT_MS)
              window.webContents.send('preview:popup-tab', {
                openerId: props.id,
                panelId,
                url: target,
              })
              return popup.webContents
            },
          }
        })
      }
      let sameOrigin = false
      if (retained && props.id.startsWith('workspace-')) {
        try {
          sameOrigin = new URL(view.webContents.getURL()).origin === url.origin
        } catch {
          /* Load the requested URL. */
        }
      }
      // An adopted popup is already loading its page and must keep its opener.
      if (!adopted && (!retained || !sameOrigin)) await view.webContents.loadURL(url.href)
      sendPreviewState(props.id, view)
      const title = view.webContents.getTitle()
      if (title && !window.isDestroyed())
        window.webContents.send('preview:metadata', { id: props.id, title })
    })
    ipcMain.handle('preview:navigate', async (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string' ||
        typeof props.url !== 'string'
      )
        throw new Error('Invalid preview')
      const view = views.get(props.id)
      if (!view) throw new Error('Preview is not available')
      const url = new URL(props.url)
      if (!['http:', 'https:'].includes(url.protocol))
        throw new Error('Preview must use an HTTP or HTTPS URL')
      await view.webContents.loadURL(url.href)
      sendPreviewState(props.id, view)
    })
    ipcMain.on('preview:back', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      const content = views.get(props.id)?.webContents
      if (content && content.navigationHistory.getActiveIndex() > 0)
        void content.executeJavaScript('history.back()').catch(() => undefined)
    })
    ipcMain.on('preview:forward', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      const content = views.get(props.id)?.webContents
      if (content?.navigationHistory.canGoForward()) content.navigationHistory.goForward()
    })
    ipcMain.on('preview:toggle-devtools', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      const content = views.get(props.id)?.webContents
      if (content) togglePreviewDevTools(content)
    })
    ipcMain.on('preview:zoom', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      const content = views.get(props.id)?.webContents
      if (!content) return
      const action = props.action
      if (action !== 'in' && action !== 'out' && action !== 'reset') return
      const level =
        action === 'reset' ? 0 : content.getZoomLevel() + (action === 'in' ? 0.5 : -0.5)
      content.setZoomLevel(Math.max(-5, Math.min(5, level)))
    })
    ipcMain.on('preview:find', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string' ||
        typeof props.text !== 'string'
      )
        return
      const content = views.get(props.id)?.webContents
      if (!content) return
      const text = props.text.slice(0, 1000)
      if (!text) {
        content.stopFindInPage('clearSelection')
        return
      }
      content.findInPage(text, {
        forward: props.forward !== false,
        findNext: props.findNext === true,
      })
    })
    ipcMain.on('preview:stop-find', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      views.get(props.id)?.webContents.stopFindInPage('clearSelection')
    })
    ipcMain.on('preview:open-external', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      const target = views.get(props.id)?.webContents.getURL()
      if (target && /^https?:/i.test(target)) void shell.openExternal(target)
    })
    ipcMain.handle('preview:clear-storage', async (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        throw new Error('Invalid preview')
      const view = views.get(props.id)
      if (!view) throw new Error('Preview is not available')
      try {
        const origin = new URL(view.webContents.getURL()).origin
        await view.webContents.session.clearStorageData({ origin })
      } catch {
        throw new Error('Clear storage needs a loaded website.')
      }
      view.webContents.reload()
      return null
    })
    ipcMain.on('preview:bounds', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        return
      const view = views.get(props.id)
      if (!view) return
      const b = props.bounds
      if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return
      view.setBounds({
        x: Math.round(b.x),
        y: Math.round(b.y),
        width: Math.max(0, Math.round(b.width)),
        height: Math.max(0, Math.round(b.height)),
      })
      view.setVisible(Boolean(props.visible))
      // A hidden preview can keep keyboard focus, so an editor revealed in the
      // app UI would show the caret only after a click. Return focus to the
      // window content whenever the preview steps aside.
      if (!props.visible) window.webContents.focus()
      if (previewEmulations.has(props.id)) applyPreviewEmulation(props.id, view)
    })
    ipcMain.on('preview:emulate', (event, props) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof props?.id !== 'string'
      )
        return
      const view = views.get(props.id)
      if (!view) return
      if (!props.enabled) {
        previewEmulations.delete(props.id)
        view.webContents.disableDeviceEmulation()
        return
      }
      const width = Math.round(Number(props.width))
      const height = Math.round(Number(props.height))
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width < 200 ||
        width > 5000 ||
        height < 200 ||
        height > 5000
      )
        return
      previewEmulations.set(props.id, { width, height })
      applyPreviewEmulation(props.id, view)
    })
    ipcMain.on('preview:reload', (event, id) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/') ||
        typeof id !== 'string'
      )
        return
      views.get(id)?.webContents.reload()
    })
    ipcMain.on('preview:remove', (event, id) => {
      if (
        event.sender !== window.webContents ||
        !serverUrl ||
        !event.senderFrame?.url.startsWith(serverUrl + '/')
      )
        return
      previewEmulations.delete(id)
      const view = views.get(id)
      if (view) {
        window.contentView.removeChildView(view)
        view.webContents.close()
        views.delete(id)
      }
    })
    // A reload or crash replaces the renderer without running its cleanup, so
    // the native views it owned would otherwise stay above the new page.
    window.webContents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) closeViews()
    })
    window.webContents.on('render-process-gone', () => {
      closeViews()
      clearProjectTransition()
    })
    let closing = false
    window.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault()
        window.hide()
        return
      }
      if (closing) return
      event.preventDefault()
      closing = true
      closeViews()
      clearProjectTransition()
      void stopServer().finally(() => window.destroy())
    })
    window.on('closed', () => app.quit())
    await listAgentCenterProject()
    try {
      const requestedProject = projectArgument({ argv: process.argv })
      if (requestedProject) await openRegisteredProject({ directory: requestedProject })
      else await openProject(home, true)
    } catch (error) {
      await dialog.showMessageBox(window, {
        type: 'error',
        message: String(error),
      })
    }
  })
app.on('before-quit', (event) => {
  isQuitting = true
  if (sessionFlushStarted || !app.isReady()) return
  sessionFlushStarted = true
  event.preventDefault()
  void Promise.all(
    [session.defaultSession, ...previewSessions].map((current) =>
      flushWebSession({ session: current }),
    ),
  ).finally(() => app.quit())
})
process.on('SIGTERM', () => app.quit())
app.on('activate', () => {
  if (window && !window.isDestroyed()) {
    window.show()
    window.focus()
  }
})
app.on('window-all-closed', () => {
  void stopServer()
})
