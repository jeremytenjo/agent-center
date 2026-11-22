import {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  dialog,
  shell,
  Tray,
  Menu,
  nativeImage,
} from 'electron'
import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { buildTrayMenu } from './tray/tray'
import { readProjects, registerProject, createProject } from './projects/projects'
import { prepareProjectSettings } from './projects/projectSettings'

const userData = app.getPath('userData')
app.setName('Agent Center')
app.setPath('userData', userData)

const home = path.resolve(__dirname, '../..')
let window: BrowserWindow
let server: ChildProcess | undefined
let project = ''
let serverUrl: string | undefined
let tray: Tray
let isQuitting = false
const views = new Map<string, WebContentsView>()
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
async function openProject(directory: string, isHome = false) {
  if (!isHome && !existsSync(path.join(directory, '.git')))
    throw new Error('Choose a Git project directory.')
  const settingsRoot = prepareProjectSettings({ userData, directory }).root
  closeViews()
  await stopServer()
  project = directory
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
        FM_ROOT: directory,
        AGENT_CENTER_HOME: home,
        AGENT_CENTER_DESKTOP: '1',
        AGENT_CENTER_SETTINGS_ROOT: settingsRoot,
      },
      stdio: 'inherit',
    },
  )
  const url = `http://127.0.0.1:${port}`
  serverUrl = url
  for (let count = 0; count < 100; count++) {
    if (server.exitCode !== null)
      throw new Error('Agent Center server stopped during startup.')
    try {
      if ((await fetch(`${url}/api/health`)).ok) {
        await window.loadURL(url + (isHome ? '/#/projects' : '/#/'))
        if (!isHome) registerProject({ ...projectFiles(), directory })
        return
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('Agent Center server did not start.')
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
  if (!result.canceled && result.filePaths[0]) await openProject(result.filePaths[0])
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
    currentProject: project && project !== home ? path.basename(project) : undefined,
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
      if (directory !== project) void openProject(directory).catch(report)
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

if (hasSingleInstanceLock)
  app.whenReady().then(async () => {
    if (process.platform === 'darwin')
      app.dock?.setIcon(path.join(home, 'public', 'agent-center-logo.png'))
    window = new BrowserWindow({
      width: 1440,
      height: 900,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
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
    const layoutPath = (scope: 'preview' | 'workspace' | 'sections' | 'terminal') =>
      path.join(
        app.getPath('userData'),
        `layout-${scope === 'workspace' ? 'workspace-' : scope === 'sections' ? 'sections-' : scope === 'terminal' ? 'terminal-' : ''}${createHash('sha256').update(project).digest('hex')}.json`,
      )
    const layoutScope = (
      value: unknown,
    ): 'preview' | 'workspace' | 'sections' | 'terminal' =>
      value === 'workspace'
        ? 'workspace'
        : value === 'sections'
          ? 'sections'
          : value === 'terminal'
            ? 'terminal'
            : 'preview'
    ipcMain.handle('layout:load', (event, scope) => {
      if (event.sender !== window.webContents || !project)
        throw new Error('Invalid sender')
      try {
        return JSON.parse(readFileSync(layoutPath(layoutScope(scope)), 'utf8'))
      } catch {
        return null
      }
    })
    ipcMain.handle('layout:save', (event, layout, scope) => {
      if (event.sender !== window.webContents || !project)
        throw new Error('Invalid sender')
      const data = JSON.stringify(layout)
      if (data.length > 1000000) throw new Error('Layout is too large')
      writeFileSync(layoutPath(layoutScope(scope)), data)
    })
    ipcMain.handle('project:list', (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      return readProjects(projectFiles())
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
      await openProject(directory)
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
      return createProject({ ...projectFiles(), directory: result.filePath })
    })
    ipcMain.handle('project:choose', async (event) => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender')
      await chooseProject()
    })
    ipcMain.handle('preview:create', async (event, props) => {
      if (event.sender !== window.webContents || typeof props.id !== 'string')
        throw new Error('Invalid preview')
      const url = new URL(props.url)
      if (!['http:', 'https:'].includes(url.protocol))
        throw new Error('Preview must use an HTTP or HTTPS URL')
      let view = views.get(props.id)
      if (!view) {
        view = new WebContentsView({
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
          },
        })
        view.webContents.on('before-input-event', (event, input) => {
          if (
            input.type === 'keyDown' &&
            input.key.toLowerCase() === 'r' &&
            (input.meta || input.control) &&
            !input.alt &&
            !input.shift
          ) {
            event.preventDefault()
            view?.webContents.reload()
          }
        })
        views.set(props.id, view)
        window.contentView.addChildView(view)
        const preview = view
        const sendMetadata = (metadata: { title?: string; favicon?: string }) => {
          if (views.get(props.id) === preview && !window.isDestroyed())
            window.webContents.send('preview:metadata', { id: props.id, ...metadata })
        }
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
        view.webContents.setWindowOpenHandler(({ url: target }) => {
          if (/^https?:/.test(target)) void shell.openExternal(target)
          return { action: 'deny' }
        })
      }
      await view.webContents.loadURL(url.href)
    })
    ipcMain.on('preview:bounds', (event, props) => {
      if (event.sender !== window.webContents) return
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
    })
    ipcMain.on('preview:reload', (event, id) => {
      if (event.sender !== window.webContents || typeof id !== 'string') return
      views.get(id)?.webContents.reload()
    })
    ipcMain.on('preview:remove', (event, id) => {
      if (event.sender !== window.webContents) return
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
    window.webContents.on('render-process-gone', () => closeViews())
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
      void stopServer().finally(() => window.destroy())
    })
    window.on('closed', () => app.quit())
    try {
      const requestedProject = projectArgument({ argv: process.argv })
      if (requestedProject) await openRegisteredProject({ directory: requestedProject })
      else await openProject(home, true)
    } catch (error) {
      await dialog.showMessageBox(window, { type: 'error', message: String(error) })
    }
  })
app.on('before-quit', () => {
  isQuitting = true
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
