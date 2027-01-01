import path from 'node:path'
import { BrowserWindow, screen } from 'electron'

import {
  readProjectWindowPreferences,
  windowPreferencesKey,
  writeProjectWindowPreferences,
  type SavedMacSpace,
  type SavedWindowBounds,
} from '../windowPreferences/windowPreferences'
import { isChatViewWindow, markChatViewReopenMaximized } from './chatViewWindow'
import {
  moveWindowToMacSpace,
  readWindowMacSpace,
  windowNumberFromMediaSourceId,
} from './macWindowSpaces'
import type { ControlledWindow } from './windowControlRoutes'
import {
  nextSavedWindowBounds,
  resolveInitialWindowBounds,
  type ResolvedInitialWindowBounds,
} from './windowFrameMath'

const SAVE_DEBOUNCE_MS = 250

/** Each window's save-now function, for exits that skip the window's `close`. */
const frameSavers = new WeakMap<BrowserWindow, () => void>()

/**
 * Saves the windows' frames now. A host restart exits with `app.exit`, which
 * never runs a window's `close` handler, so the restart saves them first.
 */
export function saveWindowFrames(props: { windows: BrowserWindow[] }): void {
  for (const window of props.windows) frameSavers.get(window)?.()
}

/** Initial BrowserWindow geometry for a project window or the Projects homepage window. */
export function initialProjectWindowBounds(props: {
  directory: string
  projectsScreen: boolean
  userDataDirectory: string
}): {
  bounds: ResolvedInitialWindowBounds
  chatView: boolean
  macSpace?: SavedMacSpace
} {
  const { key } = windowPreferencesKey({
    directory: props.directory,
    projectsScreen: props.projectsScreen,
  })
  const prefs = readProjectWindowPreferences({
    directory: props.userDataDirectory,
    project: key,
  })
  const displays = screen.getAllDisplays().map((display) => display.workArea)
  const { bounds } = resolveInitialWindowBounds({
    saved: prefs.bounds,
    displays,
  })
  return {
    bounds,
    chatView: props.projectsScreen ? false : prefs.chatView,
    ...(prefs.macSpace ? { macSpace: prefs.macSpace } : {}),
  }
}

function captureCurrentBounds(props: { window: BrowserWindow }): {
  bounds: SavedWindowBounds
} {
  const maximized = props.window.isMaximized()
  const rect = maximized ? props.window.getNormalBounds() : props.window.getBounds()
  return {
    bounds: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      maximized,
    },
  }
}

function spaceCacheDirectory(props: { userDataDirectory: string }): {
  directory: string
} {
  return { directory: path.join(props.userDataDirectory, 'bin') }
}

/**
 * Restores a window's maximized state and macOS desktop (Space), then persists
 * its position, size, and macOS Space whenever the window moves, resizes,
 * focuses, or closes (for both project windows and the Projects homepage).
 */
export function attachWindowFramePersistence(props: {
  target: ControlledWindow
  userDataDirectory: string
  initialMaximized: boolean
  initialChatView: boolean
  initialMacSpace?: SavedMacSpace
}): void {
  const { target } = props
  const { window } = target
  const { directory: cacheDirectory } = spaceCacheDirectory({
    userDataDirectory: props.userDataDirectory,
  })

  if (props.initialMaximized) {
    // Chat View narrows the window, so it reopens unmaximized and maximizes
    // again when Chat View is turned off.
    if (props.initialChatView) markChatViewReopenMaximized({ window })
    else window.maximize()
  }

  let restoringSpace = Boolean(props.initialMacSpace && process.platform === 'darwin')
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let spaceCheckInFlight = false

  const saveBoundsNow = (): void => {
    if (window.isDestroyed() || window.isMinimized()) return
    const { key } = windowPreferencesKey({
      directory: target.project,
      projectsScreen: target.projectsScreen,
    })
    const previous = readProjectWindowPreferences({
      directory: props.userDataDirectory,
      project: key,
    }).bounds
    const { bounds: current } = captureCurrentBounds({ window })
    const { active: chatViewActive } = target.projectsScreen
      ? { active: false }
      : isChatViewWindow({ window })
    const { bounds } = nextSavedWindowBounds({
      current,
      previous,
      chatViewActive,
    })
    try {
      writeProjectWindowPreferences({
        directory: props.userDataDirectory,
        project: key,
        preferences: {
          bounds,
          ...(chatViewActive
            ? { chatViewSize: { width: current.width, height: current.height } }
            : {}),
        },
      })
    } catch {
      // Saving window bounds is best-effort.
    }
  }

  const saveMacSpaceNow = (): void => {
    if (
      process.platform !== 'darwin' ||
      restoringSpace ||
      spaceCheckInFlight ||
      window.isDestroyed() ||
      window.isMinimized() ||
      window.isFullScreen()
    ) {
      return
    }
    const { windowId } = windowNumberFromMediaSourceId({
      mediaSourceId: window.getMediaSourceId(),
    })
    if (!windowId) return
    const { key } = windowPreferencesKey({
      directory: target.project,
      projectsScreen: target.projectsScreen,
    })
    spaceCheckInFlight = true
    void readWindowMacSpace({ windowId, cacheDirectory })
      .then(({ macSpace }) => {
        if (!macSpace) return
        writeProjectWindowPreferences({
          directory: props.userDataDirectory,
          project: key,
          preferences: { macSpace },
        })
      })
      .catch(() => undefined)
      .finally(() => {
        spaceCheckInFlight = false
      })
  }

  const scheduleSave = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = undefined
      saveBoundsNow()
      saveMacSpaceNow()
    }, SAVE_DEBOUNCE_MS)
  }

  if (props.initialMacSpace && process.platform === 'darwin') {
    const { windowId } = windowNumberFromMediaSourceId({
      mediaSourceId: window.getMediaSourceId(),
    })
    if (windowId) {
      void moveWindowToMacSpace({
        windowId,
        macSpace: props.initialMacSpace,
        cacheDirectory,
      })
        .catch(() => undefined)
        .finally(() => {
          restoringSpace = false
        })
    } else {
      restoringSpace = false
    }
  } else {
    saveMacSpaceNow()
  }

  frameSavers.set(window, () => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    saveBoundsNow()
    saveMacSpaceNow()
  })
  window.on('move', scheduleSave)
  window.on('resize', scheduleSave)
  window.on('maximize', () => {
    saveBoundsNow()
    saveMacSpaceNow()
  })
  window.on('unmaximize', () => {
    saveBoundsNow()
    saveMacSpaceNow()
  })
  window.on('focus', saveMacSpaceNow)
  window.on('blur', saveMacSpaceNow)
  window.on('close', () => frameSavers.get(window)?.())
}

/**
 * Creates a BrowserWindow with the project's saved screen position and size,
 * ready to have frame/Space persistence attached once wrapped as an AppWindow.
 */
export function createProjectBrowserWindow(props: {
  directory: string
  projectsScreen: boolean
  userDataDirectory: string
  preloadPath: string
}): {
  window: BrowserWindow
  initialMaximized: boolean
  initialChatView: boolean
  initialMacSpace?: SavedMacSpace
} {
  const { bounds, chatView, macSpace } = initialProjectWindowBounds({
    directory: props.directory,
    projectsScreen: props.projectsScreen,
    userDataDirectory: props.userDataDirectory,
  })
  const window = new BrowserWindow({
    ...(bounds.x !== undefined && bounds.y !== undefined
      ? { x: bounds.x, y: bounds.y }
      : {}),
    width: bounds.width,
    height: bounds.height,
    show: true,
    backgroundColor: '#070708',
    title: props.projectsScreen ? 'Agent Center' : path.basename(props.directory),
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 9 },
        }
      : {}),
    webPreferences: {
      preload: props.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  return {
    window,
    initialMaximized: bounds.maximized,
    initialChatView: chatView,
    ...(macSpace ? { initialMacSpace: macSpace } : {}),
  }
}
