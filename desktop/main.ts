import { defaultPublishingRegistry } from '../src/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingOAuth } from '../src/core/publishing/publishingOAuth/publishingOAuth'
import { writePublishingCredential } from '../src/core/publishing/publishingCredentials/publishingCredentials'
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
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { ProjectStartup } from '../src/lib/projectStartup/projectStartup'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  createBrowserControlServer,
  type BrowserControlView,
} from './browserControl/createBrowserControlServer/createBrowserControlServer'
import { buildDockMenu } from './buildDockMenu/buildDockMenu'
import { buildTrayMenu, trayCountTitle } from './tray/tray'
import { readInspectorRequest } from './inspectorRequest/inspectorRequest'
import { launchScreenHtml } from './launchScreenHtml/launchScreenHtml'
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
  listProjects,
  readProjects,
  registerProject,
  readProjectLogo,
  createProject,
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
import { projectArgument } from './projectArgument/projectArgument'
import { saveReloadWindows, takeReloadWindows } from './reloadWindows/reloadWindows'
import { createNotificationHub } from './notifications/notifications'
import type { HostNotification } from './notifications/notificationProtocol'
import {
  hostReloadExitCode,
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
/**
 * Every project opens in its own window with its own Agent Center server and
 * preview views. The Projects screen is a window too.
 */
type AppWindow = {
  window: BrowserWindow
  server?: ChildProcess
  project: string
  /**
   * The Projects screen is a state, not a path: the Agent Center repository the
   * host comes from can also be open as an ordinary project.
   */
  projectsScreen: boolean
  serverUrl?: string
  browserControlToken?: string
  publishingHostToken?: string
  views: Map<string, WebContentsView>
  /**
   * Pages opened with `window.open` (OAuth popups) wait here, keyed by the new
   * tab's panel id, until the renderer adds the tab and adopts the view.
   */
  pendingPopups: Map<string, WebContentsView>
  previewEmulations: Map<string, { width: number; height: number }>
  projectTransition?: WebContentsView
  projectTransitionTimer?: ReturnType<typeof setTimeout>
  editableFocus: boolean
  /** Set once the window starts closing; its page may no longer add previews. */
  closing: boolean
  /** The startup splash. The project page waits for it so the two loads cannot cross. */
  launchScreen?: Promise<void>
  /** Clock for the splash progress bar, so a cover continues instead of restarting. */
  launchProgressStartedAt?: number
  /** Covers the window while the real page replaces the splash, until it has painted. */
  launchCover?: WebContentsView
  queue: ReturnType<typeof createProjectSwitchQueue>
}
const workspaceStartupSchema = z.object({
  workspaceId: z.string().regex(/^(main|worktree-[a-f0-9]{12})$/),
  workspaceName: z.string().min(1).max(256),
  electronPreview: z.boolean(),
})
const appWindows = new Set<AppWindow>()
/** The most recently focused window first, for the tray and notifications. */
let focusOrder: AppWindow[] = []
let tray: Tray
let isQuitting = false
let sessionFlushStarted = false
const POPUP_ADOPT_TIMEOUT_MS = 15_000
let browserControlUrl: string | undefined
const browserControlServer = createBrowserControlServer({
  resolveWindow: (props) => {
    const match = liveWindows().find(
      (item) => item.browserControlToken && item.browserControlToken === props.token,
    )
    if (!match) return undefined
    return {
      views: match.views as unknown as Map<string, BrowserControlView>,
      isDestroyed: () => match.window.isDestroyed(),
      openTab: (args) => openAgentBrowserTab(match, args.url),
    }
  },
})

/**
 * Opens a Browser panel tab for an agent. The view waits with the OAuth
 * popups until the workspace dock adds a tab for it and adopts it
 * (`preview:create`), so the tab behaves exactly like one the user opened.
 */
async function openAgentBrowserTab(
  target: AppWindow,
  url: string,
): Promise<{ tabId: string }> {
  if (target.closing || target.window.isDestroyed()) throw new Error('The window is closing.')
  const panelId = randomUUID()
  const view = new WebContentsView({
    webPreferences: {
      session: projectPreviewSession(target.project),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })
  target.pendingPopups.set(panelId, view)
  void view.webContents.loadURL(url).catch(() => undefined)
  target.window.webContents.send('preview:agent-tab', { panelId, url })
  const deadline = Date.now() + POPUP_ADOPT_TIMEOUT_MS
  const adopted = async (): Promise<string | undefined> => {
    const entry = [...target.views.entries()].find(([, candidate]) => candidate === view)
    if (entry) return entry[0]
    if (Date.now() >= deadline || view.webContents.isDestroyed()) return undefined
    await new Promise((resolve) => setTimeout(resolve, 100))
    return adopted()
  }
  const tabId = await adopted()
  if (tabId) return { tabId }
  if (target.pendingPopups.get(panelId) === view) target.pendingPopups.delete(panelId)
  if (!view.webContents.isDestroyed()) view.webContents.close()
  throw new Error(
    'The Browser panel did not open the tab. Ask the user to show the workspace in Agent Center, then try again.',
  )
}

function liveWindows(): AppWindow[] {
  return [...appWindows].filter((item) => !item.window.isDestroyed())
}
function windowFor(sender: Electron.WebContents): AppWindow | undefined {
  return liveWindows().find((item) => item.window.webContents === sender)
}
/** The window that sent an IPC message, when it shows its own project page. */
function appFrame(
  event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent,
): AppWindow | undefined {
  const target = windowFor(event.sender)
  if (
    !target?.serverUrl ||
    target.closing ||
    !event.senderFrame?.url.startsWith(target.serverUrl + '/')
  )
    return undefined
  return target
}
function projectWindow(directory: string): AppWindow | undefined {
  return liveWindows().find((item) => !item.projectsScreen && item.project === directory)
}
function projectsWindow(): AppWindow | undefined {
  return liveWindows().find((item) => item.projectsScreen)
}
function closeProjectsWindow(): void {
  liveWindows()
    .filter((item) => item.projectsScreen && !item.closing)
    .forEach((item) => item.window.close())
}
function recentWindow(): AppWindow | undefined {
  return focusOrder.find((item) => !item.window.isDestroyed()) ?? liveWindows()[0]
}
function recentProjectWindow(): AppWindow | undefined {
  return (
    focusOrder.find((item) => !item.window.isDestroyed() && !item.projectsScreen) ??
    liveWindows().find((item) => !item.projectsScreen)
  )
}
function focusWindow(target: AppWindow): void {
  if (target.window.isMinimized()) target.window.restore()
  target.window.show()
  target.window.focus()
}
function sendToAll(channel: string, ...args: unknown[]): void {
  for (const item of liveWindows()) item.window.webContents.send(channel, ...args)
}
/**
 * Code Inspector asks its dev server to launch the editor with a request shaped
 * like `/?file=<absolute path>&line=<n>&column=<n>`. Intercept that request from
 * preview views so inspected files open in Agent Center even when the preview's
 * dev server was started outside the app.
 */
async function openInspectedFile(
  target: AppWindow,
  props: {
    file: string
    line?: number
    column?: number
  },
): Promise<void> {
  if (!target.serverUrl) return
  await fetch(`${target.serverUrl}/api/inspector/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(props),
    signal: AbortSignal.timeout(3000),
  }).catch(() => undefined)
}

function launchScreenAddress(props?: { progressStartedAt?: number }): string {
  const logoFile = existsSync(path.join(home, 'public', 'agent-center-logo.png'))
    ? path.join(home, 'public', 'agent-center-logo.png')
    : path.join(home, 'public', 'logo-dark.png')
  return `data:text/html;charset=utf-8,${encodeURIComponent(
    launchScreenHtml({
      logoDataUrl: `data:image/png;base64,${readFileSync(logoFile).toString('base64')}`,
      progressStartedAt: props?.progressStartedAt,
    }).html,
  )}`
}

function clearLaunchCover(target: AppWindow) {
  const cover = target.launchCover
  if (!cover) return
  target.launchCover = undefined
  if (!target.window.isDestroyed()) target.window.contentView.removeChildView(cover)
  cover.webContents.close()
}

/** Keep the splash above the window until the loaded page has something to show. */
async function coverUntilPainted(target: AppWindow): Promise<void> {
  if (target.projectTransition || target.window.isDestroyed()) return
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  try {
    await view.webContents.loadURL(
      launchScreenAddress({ progressStartedAt: target.launchProgressStartedAt }),
    )
    if (target.window.isDestroyed()) {
      view.webContents.close()
      return
    }
    const bounds = target.window.getContentBounds()
    view.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height })
    view.setBackgroundColor('#1a1a1d')
    target.window.contentView.addChildView(view)
    target.launchCover = view
  } catch (error) {
    view.webContents.close()
    throw error
  }
}

async function playLaunchExit(target: AppWindow): Promise<void> {
  const cover = target.launchCover
  if (!cover || cover.webContents.isDestroyed()) return
  cover.setBackgroundColor('#00000000')
  await cover.webContents.executeJavaScript('window.launchExit()').catch(() => undefined)
}

async function waitForAppPaint(target: AppWindow): Promise<void> {
  const painted = target.window.webContents
    .executeJavaScript(
      `new Promise((resolve) => {
        const tick = () => {
          const root = document.getElementById('root')
          if (root && root.childElementCount > 0) requestAnimationFrame(() => resolve(true))
          else requestAnimationFrame(tick)
        }
        tick()
      })`,
    )
    .catch(() => undefined)
  await Promise.race([
    painted,
    new Promise((resolve) => setTimeout(resolve, 15000)),
  ])
}

function clearProjectTransition(target: AppWindow) {
  if (target.projectTransitionTimer) clearTimeout(target.projectTransitionTimer)
  target.projectTransitionTimer = undefined
  const transition = target.projectTransition
  if (!transition) return
  target.projectTransition = undefined
  if (!target.window.isDestroyed()) target.window.contentView.removeChildView(transition)
  transition.webContents.close()
}
async function showProjectTransition(target: AppWindow, props: { projectName: string }) {
  clearProjectTransition(target)
  const { window } = target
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
    target.projectTransition = view
    target.projectTransitionTimer = setTimeout(() => clearProjectTransition(target), 15000)
  } catch (error) {
    view.webContents.close()
    throw error
  }
}
function applyPreviewEmulation(target: AppWindow, id: string, view: WebContentsView): void {
  const emulation = target.previewEmulations.get(id)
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
  target: AppWindow,
  id: string,
  view: WebContentsView,
  selection?: string,
): void {
  const { window } = target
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

function browserHistoryPath(project: string): string {
  return projectIsolation({ userData, project }).historyFile
}

function readBrowserFavorites(project: string): BrowserHistoryEntry[] {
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

function readBrowserHistory(project: string): BrowserHistoryEntry[] {
  try {
    const value: unknown = JSON.parse(readFileSync(browserHistoryPath(project), 'utf8'))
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

function writeBrowserHistory(project: string, entries: BrowserHistoryEntry[]): void {
  try {
    mkdirSync(path.dirname(browserHistoryPath(project)), { recursive: true })
    writeFileSync(
      browserHistoryPath(project),
      JSON.stringify(entries.slice(0, 150)),
      'utf8',
    )
  } catch {
    /* History remains available for this session. */
  }
}

function sendPreviewState(target: AppWindow, id: string, view: WebContentsView): void {
  const { window } = target
  if (target.views.get(id) !== view || window.isDestroyed()) return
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
    const directory = projectArgument({ argv })
    if (directory) {
      void openRegisteredProject({ directory }).catch(reportError)
      return
    }
    void openProjectsWindow().catch(reportError)
  })

function reportError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  const parent = recentWindow()?.window
  return parent
    ? dialog.showMessageBox(parent, { type: 'error', message })
    : dialog.showMessageBox({ type: 'error', message })
}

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
function closeViews(target: AppWindow) {
  target.views.forEach((view) => {
    if (!target.window.isDestroyed()) target.window.contentView.removeChildView(view)
    view.webContents.close()
  })
  target.views.clear()
  target.previewEmulations.clear()
}
async function stopServer(target: AppWindow) {
  const child = target.server
  const url = target.serverUrl
  target.server = undefined
  target.serverUrl = undefined
  target.browserControlToken = undefined
  target.publishingHostToken = undefined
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
/** Notifications the user opened for projects that are still loading. */
const pendingNotifications = new Map<string, HostNotification>()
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
  currentProject: () => recentProjectWindow()?.project,
  shouldAnnounce: () => !liveWindows().some((item) => item.window.isFocused()),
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
  onChange: () => sendToAll('notifications:changed'),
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

/** Show a notification's agent in its project's window, opening it when needed. */
async function openHostNotification(item: HostNotification): Promise<void> {
  const open = projectWindow(item.projectPath)
  if (open?.serverUrl) {
    focusWindow(open)
    closeProjectsWindow()
    open.window.webContents.send('notifications:open', item)
    return
  }
  if (
    !readProjects(projectFiles()).projects.some(
      (entry) => entry.path === item.projectPath,
    )
  )
    throw new Error('Project is not registered.')
  pendingNotifications.set(item.projectPath, item)
  await openProjectWindow({ directory: item.projectPath })
}

/** Sends the steps of adding or creating a project to the Projects page. */
function createProjectInit(target: AppWindow, props: {
  flow: ProjectInitProgress['flow']
  projectName: string
  steps: Omit<ProjectInitStep, 'status'>[]
}): ProjectInit {
  return createProjectInitTracker({
    ...props,
    send: (progress) => {
      if (!target.window.isDestroyed())
        target.window.webContents.send('project:init-progress', progress)
    },
  })
}

/**
 * Open a project in its own window: focus the window that already shows it,
 * or create one. `init` reports the steps to the window that asked (the
 * Projects page) while the new window shows the loading skeleton.
 */
async function openProjectWindow(props: {
  directory: string
  init?: ProjectInit
  /** Leave the Projects window open, for a caller that is still showing a page. */
  keepProjectsWindow?: boolean
}): Promise<void> {
  const open = projectWindow(props.directory)
  if (open) {
    focusWindow(open)
    props.init?.start('open')
    if (!props.keepProjectsWindow) closeProjectsWindow()
    return
  }
  props.init?.start('git')
  if (!existsSync(path.join(props.directory, '.git')))
    throw new Error('Choose a Git project directory.')
  const target = createAppWindow({ directory: props.directory, projectsScreen: false })
  try {
    await target.queue.enqueue(() =>
      loadProject(target, props.directory, false, true, props.init),
    )
  } catch (error) {
    // A window that never loaded its project has nothing to show.
    if (!target.window.isDestroyed()) target.window.destroy()
    throw error
  }
  if (!target.window.isDestroyed() && !props.keepProjectsWindow) closeProjectsWindow()
}

/** Focus the Projects window, or open one. */
async function openProjectsWindow(): Promise<void> {
  const open = projectsWindow()
  if (open) {
    focusWindow(open)
    return
  }
  const target = createAppWindow({ directory: home, projectsScreen: true })
  await target.queue.enqueue(() => loadProject(target, home, true))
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

/** Start the window's Agent Center server for `directory` and load its page. */
async function loadProject(
  target: AppWindow,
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
  const transition = preserveTransition
    ? showProjectTransition(target, { projectName: path.basename(directory) }).catch(
        () => undefined,
      )
    : undefined
  closeViews(target)
  await stopServer(target)
  target.project = directory
  target.projectsScreen = isHome
  const browserControlToken = isHome ? undefined : randomBytes(24).toString('hex')
  target.browserControlToken = browserControlToken
  const publishingHostToken = isHome ? undefined : randomBytes(32).toString('hex')
  target.publishingHostToken = publishingHostToken
  const port = await freePort()
  const renderer = path.join('desktop', '.build', 'renderer')
  const prebuilt =
    process.env.AGENT_CENTER_SOURCE !== '1' &&
    existsSync(path.join(home, renderer, 'index.html'))
  const server = spawn(
    process.execPath,
    [
      path.join(home, 'node_modules/vite/bin/vite.js'),
      ...(prebuilt ? ['preview', '--outDir', renderer, '--mode', 'development'] : []),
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
        ...(publishingHostToken ? { AGENT_CENTER_PUBLISHING_HOST_TOKEN: publishingHostToken } : {}),
        AGENT_CENTER_SETTINGS_ROOT: settingsRoot,
        AGENT_CENTER_GLOBAL_SETTINGS_ROOT: globalSettingsRoot(),
        AGENT_CENTER_PROJECT_SETTINGS_DIR: path.join(userData, 'project-settings'),
        AGENT_CENTER_PROVIDER_SCOPE: isHome ? 'global' : 'project',
        ...(browserControlUrl && browserControlToken
          ? {
              AGENT_CENTER_BROWSER_CONTROL_URL: browserControlUrl,
              AGENT_CENTER_BROWSER_CONTROL_TOKEN: browserControlToken,
            }
          : {}),
      },
      stdio: 'inherit',
    },
  )
  target.server = server
  const url = `http://127.0.0.1:${port}`
  target.serverUrl = url
  const readiness = prebuilt ? '/.agent-center/renderer-ready' : '/api/health'
  const deadline = Date.now() + 15_000
  let ready = false
  while (
    Date.now() < deadline &&
    server.exitCode === null &&
    server.signalCode === null &&
    !target.window.isDestroyed()
  ) {
    try {
      ready = (await fetch(url + readiness, { signal: AbortSignal.timeout(500) })).ok
    } catch {}
    if (ready) break
    await new Promise((resolve) => setTimeout(resolve, 50))
  }

  await transition
  if (!ready || target.window.isDestroyed()) {
    clearProjectTransition(target)
    throw new Error('Agent Center server did not start.')
  }

  init?.start('open')
  await target.launchScreen?.catch(() => undefined)
  if (!preserveTransition || !target.projectTransition) await coverUntilPainted(target)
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
    registerProject({ ...projectFiles(), directory })
    refreshDockMenu()
  }
}
/** What the title bar needs to offer host updates on the Agent Center project. */
async function readHostView(target: AppWindow) {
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
      Boolean(target.project) &&
      !target.projectsScreen &&
      (await isHostRepository({ root: target.project, hostHome: home })),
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
    ...liveWindows()
      .filter((item) => !item.projectsScreen)
      .map((item) => item.project),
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
function scheduleHostRestart(
  props: { exit: 'restart' | 'reload' } = { exit: 'restart' },
): void {
  setTimeout(() => {
    isQuitting = true
    sessionFlushStarted = true
    for (const item of liveWindows()) {
      closeViews(item)
      clearProjectTransition(item)
    }
    void Promise.all(
      [session.defaultSession, ...previewSessions].map((current) =>
        flushWebSession({ session: current }),
      ),
    )
      .catch(() => undefined)
      .then(() => Promise.all([...appWindows].map((item) => stopServer(item))))
      .finally(() => {
        if (props.exit === 'restart') {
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

/**
 * Reload restarts all of Agent Center, including the project servers, so code,
 * dependency and server changes load. A snapshot first moves to the latest
 * local main; running from source picks up the checkout as it is. The open
 * project windows come back after the restart.
 */
async function reloadHost(props: { window: BrowserWindow }): Promise<void> {
  const busy = await runningAgentReason()
  if (busy) {
    const answer = await dialog.showMessageBox(props.window, {
      type: 'warning',
      message: 'Restart Agent Center?',
      detail: busy + '\n\nRestarting stops the running agents.',
      buttons: ['Cancel', 'Restart'],
      defaultId: 0,
      cancelId: 0,
    })
    if (answer.response !== 1) return
  }
  try {
    const { repo } = await findAgentCenterRepository({ hostHome: home })
    if (repo && process.env.AGENT_CENTER_SOURCE !== '1') {
      const status = await hostStatus({ repo, userData })
      if (status.current?.path === home && status.updateAvailable)
        await updateHostSnapshot({ repo, userData })
    }
  } catch (error) {
    // Restart anyway; the current version keeps running.
    dialog.showErrorBox(
      'Could not update Agent Center',
      (error instanceof Error ? error.message : String(error)) +
        '\n\nAgent Center restarts on its current version.',
    )
  }
  try {
    saveReloadWindows({
      userData,
      projects: liveWindows()
        .filter((item) => !item.projectsScreen && item.project)
        .map((item) => item.project),
    })
  } catch {
    // Without the list, Agent Center opens the Projects window as usual.
  }
  scheduleHostRestart({ exit: 'reload' })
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
    refreshDockMenu()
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
async function openRegisteredProject(props: { directory: string }) {
  if (
    !readProjects(projectFiles()).projects.some(
      (item) => item.path === props.directory && item.available,
    )
  )
    throw new Error('Project is not registered or is unavailable.')
  await openProjectWindow({ directory: props.directory })
}
async function chooseProject(target: AppWindow) {
  const result = await dialog.showOpenDialog(target.window, {
    title: 'Open project',
    properties: ['openDirectory'],
  })
  const directory = result.filePaths[0]
  if (result.canceled || !directory) return
  // The Projects page shows the steps while the project opens in its own
  // window; the new window shows the loading skeleton.
  const init = target.projectsScreen
    ? createProjectInit(target, {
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
    await openProjectWindow({ directory, init, keepProjectsWindow: Boolean(init) })
    const project = projectWindow(directory)
    if (init && project?.serverUrl)
      await prepareInspector({ url: project.serverUrl, init })
    init?.finish()
    if (init) closeProjectsWindow()
  } catch (error) {
    init?.fail(error)
    throw error
  }
}
async function showTrayMenu() {
  // Servers belong to the project window used last.
  const current = recentProjectWindow()
  const serverUrl = current?.serverUrl
  const server = current?.server
  let previews = []
  if (serverUrl) {
    try {
      const response = await fetch(serverUrl + '/api/desktop/previews', {
        signal: AbortSignal.timeout(1000),
      })
      if (response.ok) previews = (await response.json()).previews
    } catch {}
  }
  const report = reportError
  const items = buildTrayMenu({
    projects: readProjects(projectFiles()).projects,
    previews,
    currentProject: current ? path.basename(current.project) : undefined,
    serverRunning: Boolean(
      server && server.exitCode === null && server.signalCode === null,
    ),
    serverPort: serverUrl ? new URL(serverUrl).port : undefined,
    showWindow: () => {
      void openProjectsWindow().catch(report)
    },
    openProject: (directory) => {
      void openProjectWindow({ directory }).catch(report)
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

function refreshDockMenu(): void {
  if (process.platform !== 'darwin' || !app.dock) return
  const { items } = buildDockMenu({
    projects: readProjects(projectFiles()).projects,
    openProject: (directory) => {
      void openProjectWindow({ directory }).catch(reportError)
    },
    showProjects: () => {
      void openProjectsWindow().catch(reportError)
    },
  })
  app.dock.setMenu(Menu.buildFromTemplate(items))
}

function installApplicationMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Show Projects',
          click: () => void openProjectsWindow().catch(reportError),
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => {
            const focused = BrowserWindow.getFocusedWindow()
            const target = liveWindows().find((item) => item.window === focused)
            target?.window.webContents.send('app:close-active-tab')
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

function projectPreviewSession(project: string): Electron.Session {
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
      const owner = liveWindows().find((item) =>
        [...item.views.values()].some(
          (view) => view.webContents.id === details.webContentsId,
        ),
      )
      if (!owner) {
        callback({ cancel: false })
        return
      }
      const request = readInspectorRequest({ url: details.url }).request
      if (!request) {
        callback({ cancel: false })
        return
      }
      callback({ cancel: true })
      void openInspectedFile(owner, request)
    },
  )
  return webSession
}

/**
 * A window for one project, or for the Projects screen. Its project server,
 * preview views, and loading skeleton belong to it and stop when it closes.
 */
function createAppWindow(props: {
  directory: string
  projectsScreen: boolean
}): AppWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    show: true,
    backgroundColor: '#070708',
    title: props.projectsScreen ? 'Agent Center' : path.basename(props.directory),
    alwaysOnTop: readWindowPreferences({ directory: app.getPath('userData') }).alwaysOnTop,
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
  const target: AppWindow = {
    window,
    project: props.directory,
    projectsScreen: props.projectsScreen,
    views: new Map(),
    pendingPopups: new Map(),
    previewEmulations: new Map(),
    editableFocus: false,
    closing: false,
    queue: createProjectSwitchQueue(),
  }
  target.launchProgressStartedAt = Date.now()
  target.launchScreen = window.loadURL(launchScreenAddress())
  appWindows.add(target)
  focusOrder = [target, ...focusOrder.filter((item) => item !== target)]
  window.on('focus', () => {
    focusOrder = [target, ...focusOrder.filter((item) => item !== target)]
  })
  window.on('resize', () => {
    const bounds = window.getContentBounds()
    const next = { x: 0, y: 0, width: bounds.width, height: bounds.height }
    target.projectTransition?.setBounds(next)
    target.launchCover?.setBounds(next)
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
  window.webContents.on('before-input-event', (event, input) => {
    const action = readAppHistoryShortcut({
      key: input.key,
      meta: input.meta,
      shift: input.shift,
      alt: input.alt,
      editableFocus: target.editableFocus,
    }).action
    if (!action) return
    event.preventDefault()
    const history = window.webContents.navigationHistory
    const index = history.getActiveIndex()
    const entry = history.getEntryAtIndex(action === 'back' ? index - 1 : index + 1)
    if (!entry?.url || !target.serverUrl) return
    if (!isAppHistoryUrl({ url: entry.url, appUrl: target.serverUrl })) return
    if (action === 'back') history.goBack()
    else history.goForward()
  })
  // A reload or crash replaces the renderer without running its cleanup, so
  // the native views it owned would otherwise stay above the new page.
  window.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) closeViews(target)
  })
  window.webContents.on('render-process-gone', () => {
    closeViews(target)
    clearProjectTransition(target)
  })
  window.on('close', (event) => {
    if (target.closing) return
    // Stop the window's project server before the window goes away. Closing
    // the previews tells the page they closed; `closing` keeps it from adding
    // them back while the server stops.
    event.preventDefault()
    target.closing = true
    closeViews(target)
    clearProjectTransition(target)
    clearLaunchCover(target)
    void stopServer(target).finally(() => {
      if (!window.isDestroyed()) window.destroy()
    })
  })
  window.on('closed', () => {
    // Views outlive their window unless closed; close any left behind.
    closeViews(target)
    for (const popup of target.pendingPopups.values())
      if (!popup.webContents.isDestroyed()) popup.webContents.close()
    target.pendingPopups.clear()
    appWindows.delete(target)
    focusOrder = focusOrder.filter((item) => item !== target)
    void stopServer(target)
    // Closing a window defers its close to stop its server, which cancels a
    // quit in progress; finish the quit once the last window is gone.
    if (isQuitting && liveWindows().length === 0) app.quit()
  })
  return target
}

if (hasSingleInstanceLock)
  app.whenReady().then(async () => {
    // Opt-in renderer accessibility so macOS AX automation (agent-device,
    // VoiceOver-style tooling) can read the React UI.
    if (process.env.AGENT_CENTER_ACCESSIBILITY === '1')
      app.setAccessibilitySupportEnabled(true)
    // The Dock icon comes from the app bundle (see desktop/start.ts). Setting it
    // here from a PNG would replace the system-shaped icon with a legacy one.
    if (process.platform === 'darwin') refreshDockMenu()
    try {
      browserControlUrl = (await browserControlServer.start()).url
    } catch {
      browserControlUrl = undefined
    }
    installApplicationMenu()
    ipcMain.handle('window:toggle-always-on-top', (event) => {
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid window')
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid window')
      const { window, views, pendingPopups, previewEmulations, project } = target
      return window.isAlwaysOnTop()
    })
    /**
     * Code Inspector opens the source line while the click still belongs to the
     * preview or another window. Focus the app window and its web contents so
     * the editor can take the caret the inspector just revealed.
     */
    ipcMain.on('window:focus', (event) => {
      const target = windowFor(event.sender)
      if (!target) return
      const { window, views, pendingPopups, previewEmulations, project } = target
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
      window.webContents.focus()
    })
    ipcMain.on(
      'window:title-menu',
      (event, props?: { pinned?: boolean; agentsOpen?: boolean }) => {
        const target = windowFor(event.sender)
        if (!target) return
        const { window, views, pendingPopups, previewEmulations, project } = target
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
          { label: 'Reload', click: () => void reloadHost({ window }) },
        ])
        menu.popup({ window })
      },
    )
    ipcMain.on('app:editable-focus', (event, editable) => {
      const target = windowFor(event.sender)
      if (target) target.editableFocus = editable === true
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
      project: string,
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
    const startupPath = (project: string) =>
      path.join(
        userData,
        `project-startup-${createHash('sha256').update(project).digest('hex')}.json`,
      )
    const readLayoutFile = (file: string): unknown => {
      try {
        return JSON.parse(readFileSync(file, 'utf8'))
      } catch {
        return null
      }
    }
    ipcMain.handle('project:bootstrap', (event): ProjectStartup => {
      const target = appFrame(event)
      if (!target) throw new Error('Project is switching.')
      const projectPath = realpathSync(target.project)
      return {
        storageScope: createHash('sha256').update(projectPath).digest('hex'),
        projectPath,
        projectName: path.basename(projectPath),
        sectionsLayout: target.projectsScreen
          ? null
          : readLayoutFile(layoutPath(target.project, 'sections')),
        workspace: target.projectsScreen
          ? null
          : (workspaceStartupSchema.safeParse(readLayoutFile(startupPath(target.project)))
              .data ?? null),
      }
    })
    ipcMain.handle('publishing:confirm', async (event, input: unknown) => {
      const target = appFrame(event)
      if (!target?.publishingHostToken || !target.serverUrl ||
          event.senderFrame !== event.sender.mainFrame || !target.window.isFocused())
        throw new Error('Open and focus an Agent Center project window to confirm publication.')
      const url = target.serverUrl
      const key = target.publishingHostToken
      const body = JSON.stringify(input)
      if (!body || body.length > 512 * 1024) throw new Error('Invalid publishing request.')
      const request = async (stage: 'describe' | 'execute') => {
        const response = await fetch(url + '/api/content/publishing', {
          method: 'POST', body,
          headers: {
            'content-type': 'application/json',
            'x-agent-center-publishing': key,
            'x-agent-center-publishing-stage': stage,
          },
          signal: AbortSignal.timeout(35_000),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error?.message ?? 'Publishing action failed.')
        return result
      }
      const { confirmation } = await request('describe')
      if (!confirmation?.title || typeof confirmation.detail !== 'string') throw new Error('Invalid publishing confirmation.')
      if (target.serverUrl !== url || target.publishingHostToken !== key || target.closing)
        throw new Error('The project changed before publication could be confirmed.')
      const answer = await dialog.showMessageBox(target.window, {
        type: 'question', message: confirmation.title, detail: confirmation.detail,
        buttons: ['Cancel', 'Confirm'], defaultId: 0, cancelId: 0,
      })
      if (answer.response !== 1) return { cancelled: true }
      if (target.serverUrl !== url || target.publishingHostToken !== key || target.closing)
        throw new Error('The project changed before publication could be confirmed.')
      return request('execute')
    })
    ipcMain.handle('publishing:oauth', async (event, input: unknown) => {
      const target = appFrame(event)
      if (process.platform !== 'darwin' || !target?.publishingHostToken || !target.serverUrl ||
          event.senderFrame !== event.sender.mainFrame || !target.window.isFocused())
        throw new Error('Open and focus Agent Center on macOS to connect a publishing account.')
      const parsed = z.strictObject({
        destination: z.string().max(80),
        projectId: z.string().min(1).max(256).optional(),
        clientId: z.string().regex(/^[a-zA-Z0-9._-]{6,180}$/),
        media: z.boolean(),
        ownership: z.enum(['personal', 'project']),
      }).parse(input)
      const adapter = defaultPublishingRegistry.get(parsed.destination)
      if (!adapter?.oauth) throw new Error('Browser authorization is unavailable for this destination.')
      const key = target.publishingHostToken
      const serverUrl = target.serverUrl
      const answer = await dialog.showMessageBox(target.window, {
        type: 'question', message: 'Connect to ' + adapter.label + '?',
        detail: [
          'Continue in your browser with the account you want to connect.',
          parsed.ownership === 'personal' ? 'This account is available across projects.' : 'This account is limited to the selected project.',
          parsed.media ? 'Request publishing and media upload permissions.' : 'Request publishing permissions.',
        ].join('\n'),
        buttons: ['Cancel', 'Open browser'], defaultId: 0, cancelId: 0,
      })
      if (answer.response !== 1) return { cancelled: true }
      if (target.serverUrl !== serverUrl || target.publishingHostToken !== key || target.closing)
        throw new Error('The project changed before account authorization.')
      const { credential } = await publishingOAuth({
        config: adapter.oauth, clientId: parsed.clientId, media: parsed.media,
        openBrowser: (url) => shell.openExternal(url),
      })
      if (target.serverUrl !== serverUrl || target.publishingHostToken !== key || target.closing)
        throw new Error('The project changed during account authorization.')
      const reference = 'oauth-' + randomBytes(16).toString('hex')
      await writePublishingCredential({ destination: adapter.id, reference, credential })
      const response = await fetch(serverUrl + '/api/content/publishing', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-agent-center-publishing': key },
        body: JSON.stringify({
          operation: 'connect', destination: adapter.id, projectId: parsed.projectId,
          credential: reference, ownership: parsed.ownership,
        }),
        signal: AbortSignal.timeout(35_000),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error?.message ?? 'Could not connect the publishing account.')
      return result
    })
    ipcMain.handle('project:startup-save', (event, snapshot: unknown) => {
      const target = appFrame(event)
      const parsed = workspaceStartupSchema.safeParse(snapshot)
      if (!target || target.projectsScreen || !parsed.success) return
      const file = startupPath(target.project)
      writeFileSync(file + '.tmp', JSON.stringify(parsed.data), { mode: 0o600 })
      renameSync(file + '.tmp', file)
    })
    ipcMain.handle('layout:load', (event, scope) => {
      const target = windowFor(event.sender)
      if (
        !target ||
        !target.project ||
        !target.serverUrl ||
        !event.senderFrame?.url.startsWith(target.serverUrl + '/')
      )
        throw new Error('Project is switching.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      return readLayoutFile(
        layoutPath(project, layoutScope(scope), layoutWorkspace(scope)),
      )
    })
    ipcMain.handle('layout:save', (event, layout, scope) => {
      const target = windowFor(event.sender)
      if (
        !target ||
        !target.project ||
        !target.serverUrl ||
        !event.senderFrame?.url.startsWith(target.serverUrl + '/')
      )
        throw new Error('Project is switching.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const data = JSON.stringify(layout)
      if (data.length > 1000000) throw new Error('Layout is too large')
      writeFileSync(layoutPath(project, layoutScope(scope), layoutWorkspace(scope)), data)
    })
    ipcMain.handle('notifications:list', (event, props: unknown) => {
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      const target = windowFor(event.sender)
      if (
        !target ||
        typeof options.archived !== 'boolean' ||
        (options.items !== undefined && !items) ||
        items?.some(
          (item) =>
            !item || typeof item.projectPath !== 'string' || typeof item.id !== 'string',
        )
      )
        throw new Error('Invalid notification archive request.')
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      const target = windowFor(event.sender)
      if (
        !target ||
        !candidate ||
        typeof candidate.projectPath !== 'string' ||
        typeof candidate.id !== 'string' ||
        typeof candidate.featureId !== 'string'
      )
        throw new Error('Invalid notification.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      return openHostNotification(candidate as HostNotification)
    })
    ipcMain.handle('notifications:take-pending', (event) => {
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
      if (target.projectsScreen) return null
      const item = pendingNotifications.get(project)
      if (!item) return null
      pendingNotifications.delete(project)
      return item
    })
    void notificationHub.poll().catch(() => undefined)
    setInterval(() => void notificationHub.poll().catch(() => undefined), 30_000)
    ipcMain.handle('project:list', (event, options: { logos?: boolean } | undefined) => {
      if (!appFrame(event)) throw new Error('Invalid sender')
      return options?.logos === true
        ? listProjects(projectFiles())
        : readProjects(projectFiles())
    })
    ipcMain.handle('project:logo', (event) => {
      const target = appFrame(event)
      if (!target || target.projectsScreen) return {}
      return readProjectLogo({ directory: target.project })
    })
    ipcMain.handle('project:set-pinned', (event, directory: unknown, pinned: unknown) => {
      const target = windowFor(event.sender)
      if (
        !target ||
        typeof directory !== 'string' ||
        typeof pinned !== 'boolean'
      )
        throw new Error('Invalid project pin request.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const result = setProjectPinned({ ...projectFiles(), directory, pinned })
      refreshDockMenu()
      return result
    })
    ipcMain.handle('project:set-logo-path', async (event, logoPath: unknown) => {
      const target = windowFor(event.sender)
      if (!target || !target.project || typeof logoPath !== 'string')
        throw new Error('Invalid project logo path.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      return setProjectLogoPath({
        ...projectFiles(),
        directory: project,
        logoPath,
      })
    })
    ipcMain.handle('project:reveal', async (event) => {
      const target = windowFor(event.sender)
      if (!target || !target.project || target.projectsScreen)
        throw new Error('Open a project before showing its folder.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const error = await shell.openPath(project)
      if (error) throw new Error(error)
    })
    ipcMain.handle('project:remove', async (event) => {
      const target = windowFor(event.sender)
      if (!target || !target.project || target.projectsScreen)
        throw new Error('Open a project before removing it.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const result = removeProject({ ...projectFiles(), directory: project })
      refreshDockMenu()
      // The removed project's window closes; the Projects window takes over.
      await openProjectsWindow()
      window.close()
      return result
    })
    ipcMain.handle('host:status', async (event) => {
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
      return readHostView(target)
    })
    ipcMain.handle('host:update', async (event) => {
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const state = await rollbackHostSnapshot({
        userData,
        busy: runningAgentReason,
      })
      scheduleHostRestart()
      return state
    })
    ipcMain.handle('project:home', async (event) => {
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      await openProjectsWindow()
    })
    ipcMain.handle('project:open', async (event, directory, options: unknown) => {
      const target = windowFor(event.sender)
      if (
        !target ||
        !readProjects(projectFiles()).projects.some((item) => item.path === directory)
      )
        throw new Error('Project is not registered.')
      // A caller that keeps its page (App Settings) only brings the project's
      // window forward; it is never navigated or closed.
      const keepCaller =
        typeof options === 'object' &&
        options !== null &&
        (options as { keepCaller?: unknown }).keepCaller === true
      if (keepCaller) {
        if (!target.projectsScreen && target.project === directory) {
          focusWindow(target)
          return
        }
        await openProjectWindow({ directory, keepProjectsWindow: true })
        return
      }
      // A project window asking for its own project just goes to its home.
      if (!target.projectsScreen && target.project === directory && target.serverUrl) {
        await target.window.loadURL(target.serverUrl + '/#/')
        return
      }
      await openProjectWindow({ directory })
    })
    ipcMain.on('project:home-ready', (event) => {
      const target = windowFor(event.sender)
      if (target) clearProjectTransition(target)
    })
    ipcMain.handle('project:create', async (event) => {
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const result = await dialog.showSaveDialog(window, {
        title: 'Create project',
        buttonLabel: 'Create project',
        nameFieldLabel: 'Project name',
        defaultPath: path.join(app.getPath('documents'), 'new-project'),
      })
      if (result.canceled || !result.filePath) return null
      const inspector = waitingInspectorSteps().steps
      const init = createProjectInit(target, {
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
        refreshDockMenu()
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
      const target = windowFor(event.sender)
      if (!target) throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
      await chooseProject(target)
    })
    ipcMain.handle('browser-history:load', (event) => {
      const target = appFrame(event)
      if (
        !target
      )
        throw new Error('Project is switching.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      return { entries: readBrowserHistory(project) }
    })
    ipcMain.on('preview:page-menu', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      const view = views.get(props.id)
      if (!view) return
      showPreviewPageMenu(target, props.id, view)
    })
    ipcMain.handle('preview:capture', async (event, id) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof id !== 'string'
      )
        throw new Error('Invalid sender')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const view = views.get(id)
      if (!view) return ''
      const image = await view.webContents.capturePage()
      return image.isEmpty() ? '' : image.toDataURL()
    })
    ipcMain.handle('browser-history:record', (event, props) => {
      const target = appFrame(event)
      if (
        !target
      )
        throw new Error('Project is switching.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const entry = normalizeBrowserHistoryEntry(
        (props as { entry?: unknown } | undefined)?.entry,
      )
      if (!entry) throw new Error('Invalid history entry')
      writeBrowserHistory(project, mergeBrowserHistory(readBrowserHistory(project), [entry]))
      return null
    })
    ipcMain.handle('browser-favorites:load', (event) => {
      const target = appFrame(event)
      if (
        !target
      )
        throw new Error('Project is switching.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      return { entries: readBrowserFavorites(project) }
    })
    ipcMain.handle('browser-favorites:set', (event, props) => {
      const target = appFrame(event)
      if (
        !target
      )
        throw new Error('Project is switching.')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const entry = normalizeBrowserHistoryEntry(props?.entry)
      if (!entry || typeof props?.favorite !== 'boolean')
        throw new Error('Invalid favorite')
      const entries = readBrowserFavorites(project)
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
      const target = appFrame(event)
      if (
        !target ||
        typeof props.id !== 'string'
      )
        throw new Error('Invalid preview')
      const { window, views, pendingPopups, previewEmulations, project } = target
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
                  session: projectPreviewSession(project),
                  nodeIntegration: false,
                  contextIsolation: true,
                  sandbox: true,
                },
              })
        view.webContents.on('context-menu', (_event, params) => {
          showPreviewPageMenu(target, props.id, view!, params.selectionText)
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
        const sendState = () => sendPreviewState(target, props.id, preview)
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
                  session: projectPreviewSession(project),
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
      sendPreviewState(target, props.id, view)
      const title = view.webContents.getTitle()
      if (title && !window.isDestroyed())
        window.webContents.send('preview:metadata', { id: props.id, title })
    })
    ipcMain.handle('preview:navigate', async (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string' ||
        typeof props.url !== 'string'
      )
        throw new Error('Invalid preview')
      const { window, views, pendingPopups, previewEmulations, project } = target
      const view = views.get(props.id)
      if (!view) throw new Error('Preview is not available')
      const url = new URL(props.url)
      if (!['http:', 'https:'].includes(url.protocol))
        throw new Error('Preview must use an HTTP or HTTPS URL')
      await view.webContents.loadURL(url.href)
      sendPreviewState(target, props.id, view)
    })
    ipcMain.on('preview:back', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      const content = views.get(props.id)?.webContents
      if (content && content.navigationHistory.getActiveIndex() > 0)
        void content.executeJavaScript('history.back()').catch(() => undefined)
    })
    ipcMain.on('preview:forward', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      const content = views.get(props.id)?.webContents
      if (content?.navigationHistory.canGoForward()) content.navigationHistory.goForward()
    })
    ipcMain.on('preview:toggle-devtools', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      const content = views.get(props.id)?.webContents
      if (content) togglePreviewDevTools(content)
    })
    ipcMain.on('preview:zoom', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      const content = views.get(props.id)?.webContents
      if (!content) return
      const action = props.action
      if (action !== 'in' && action !== 'out' && action !== 'reset') return
      const level =
        action === 'reset' ? 0 : content.getZoomLevel() + (action === 'in' ? 0.5 : -0.5)
      content.setZoomLevel(Math.max(-5, Math.min(5, level)))
    })
    ipcMain.on('preview:find', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string' ||
        typeof props.text !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      views.get(props.id)?.webContents.stopFindInPage('clearSelection')
    })
    ipcMain.on('preview:open-external', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      const address = views.get(props.id)?.webContents.getURL()
      if (address && /^https?:/i.test(address)) void shell.openExternal(address)
    })
    ipcMain.handle('preview:clear-storage', async (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        throw new Error('Invalid preview')
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      const target = appFrame(event)
      if (
        !target
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      // window content when the preview steps aside, but only inside the
      // focused window: focusing web contents also raises its window, and
      // bounds updates arrive while the person works in another window.
      if (!props.visible && window.isFocused() && view.webContents.isFocused())
        window.webContents.focus()
      if (previewEmulations.has(props.id)) applyPreviewEmulation(target, props.id, view)
    })
    ipcMain.on('preview:emulate', (event, props) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof props?.id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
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
      applyPreviewEmulation(target, props.id, view)
    })
    ipcMain.on('preview:reload', (event, id) => {
      const target = appFrame(event)
      if (
        !target ||
        typeof id !== 'string'
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      views.get(id)?.webContents.reload()
    })
    ipcMain.on('preview:remove', (event, id) => {
      const target = appFrame(event)
      if (
        !target
      )
        return
      const { window, views, pendingPopups, previewEmulations, project } = target
      previewEmulations.delete(id)
      const view = views.get(id)
      if (view) {
        window.contentView.removeChildView(view)
        view.webContents.close()
        views.delete(id)
      }
    })
    await listAgentCenterProject()
    try {
      const requestedProject = projectArgument({ argv: process.argv })
      const reloaded = takeReloadWindows({ userData }).projects
      if (requestedProject) await openRegisteredProject({ directory: requestedProject })
      else if (reloaded.length)
        // After Reload, the project windows that were open come back.
        await reloaded.reduce(
          (previous, directory) =>
            previous.then(() => openRegisteredProject({ directory }).catch(() => undefined)),
          Promise.resolve(),
        )
      else await openProjectsWindow()
      if (!liveWindows().length) await openProjectsWindow()
    } catch (error) {
      // A project that cannot open still leaves the Projects window.
      await openProjectsWindow().catch(() => undefined)
      await reportError(error)
    }
  })
app.on('before-quit', (event) => {
  isQuitting = true
  if (sessionFlushStarted || !app.isReady()) return
  sessionFlushStarted = true
  event.preventDefault()
  void Promise.all([
    browserControlServer.close(),
    ...[session.defaultSession, ...previewSessions].map((current) =>
      flushWebSession({ session: current }),
    ),
  ]).finally(() => app.quit())
})
process.on('SIGTERM', () => app.quit())
app.on('activate', () => {
  if (!app.isReady()) return
  const target = recentWindow()
  if (target) focusWindow(target)
  else void openProjectsWindow().catch(reportError)
})
// Each window stops its own server when it closes. With every window closed
// Agent Center keeps running in the menu bar; the tray or Dock opens it again.
app.on('window-all-closed', () => undefined)
