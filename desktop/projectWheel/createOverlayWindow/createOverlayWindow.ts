import { BrowserWindow } from 'electron'

/**
 * The Project Wheel's frameless, transparent window. On macOS it is a panel:
 * it takes key focus (so the page sees the shortcut's modifiers lifted) without
 * activating Agent Center, so no other window comes forward and no Space
 * changes. It joins every Space, floats over full screen apps and never shows
 * in the Dock, Mission Control or the window list.
 */
export function createOverlayWindow(props: { page: string; preload: string }): {
  window: BrowserWindow
  ready: Promise<void>
} {
  const isMac = process.platform === 'darwin'
  const window = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    acceptFirstMouse: true,
    enableLargerThanScreen: true,
    roundedCorners: false,
    title: 'Project wheel',
    ...(isMac ? { type: 'panel' as const, hiddenInMissionControl: true } : {}),
    webPreferences: {
      preload: props.preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  })
  window.setAlwaysOnTop(true, 'screen-saver')
  // skipTransformProcessType keeps macOS from hiding the Dock icon and windows
  // while it changes the app's activation policy.
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  const ready = window.loadFile(props.page).then(
    () => undefined,
    () => undefined,
  )
  return { window, ready }
}
