import { app, Menu } from 'electron'
import { z } from 'zod'
import {
  isAppHistoryUrl,
  readAppHistoryShortcut,
} from '../appHistoryShortcut/appHistoryShortcut'
import { createProjectSwitchQueue } from '../projects/projectIsolation/projectIsolation'
import { closeViews } from '../previewViews/previewViews'
import { syncDockVisibility } from '../dockVisibility/dockVisibility'
import {
  attachWindowFramePersistence,
  createProjectBrowserWindow,
} from '../windowControls/windowFramePreferences'
import {
  clearProjectTransition,
  launchScreenAddress,
  resizeWindowCovers,
} from '../windowCovers/windowCovers'
import { appRoute, type AppWindow } from './appWindow'
import { releasePage, releaseWindow, stopServer } from './releaseWindow'
import type { WindowRegistry } from './windowRegistry'

/** Text editing in the page: it decides whether ⌘[ and ⌘] belong to the page. */
export const appWindowRoutes = [
  appRoute({
    channel: 'app:editable-focus',
    mode: 'send',
    sender: 'window',
    args: [z.unknown()],
    handle: ({ target, args: [editable] }) => {
      target.editableFocus = editable === true
    },
  }),
]

function showEditMenu(
  window: Electron.BrowserWindow,
  params: Electron.ContextMenuParams,
) {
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
}

/**
 * A window for one project, or for the Projects screen. Its project server,
 * preview views, and loading skeleton belong to it and stop when it closes.
 */
export function createAppWindow(props: {
  windows: WindowRegistry
  home: string
  preloadPath: string
  isQuitting: () => boolean
  directory: string
  projectsScreen: boolean
}): AppWindow {
  const userDataDirectory = app.getPath('userData')
  const created = createProjectBrowserWindow({
    directory: props.directory,
    projectsScreen: props.projectsScreen,
    userDataDirectory,
    preloadPath: props.preloadPath,
  })
  const { window } = created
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
  attachWindowFramePersistence({
    target,
    userDataDirectory,
    initialMaximized: created.initialMaximized,
    initialComposerView: created.initialComposerView,
    initialMacSpace: created.initialMacSpace,
  })
  target.launchProgressStartedAt = Date.now()
  target.launchScreen = window.loadURL(launchScreenAddress({ home: props.home }))
  props.windows.add(target)
  syncDockVisibility({ windowCount: props.windows.live().length })
  window.on('focus', () => props.windows.focused(target))
  window.on('resize', () => resizeWindowCovers(target))
  window.webContents.on('context-menu', (_event, params) => showEditMenu(window, params))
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
    void releaseWindow(target).finally(() => {
      if (!window.isDestroyed()) window.destroy()
    })
  })
  window.on('closed', () => {
    // Views outlive their window unless closed; close any left behind.
    releasePage(target)
    props.windows.remove(target)
    void stopServer(target)
    // Closing a window defers its close to stop its server, which cancels a
    // quit in progress; finish the quit once the last window is gone.
    if (props.isQuitting() && props.windows.live().length === 0) app.quit()
    else syncDockVisibility({ windowCount: props.windows.live().length })
  })
  return target
}
