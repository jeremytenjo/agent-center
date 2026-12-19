import { Menu, ipcMain, type BrowserWindow } from 'electron'
import {
  buildTitleBarMenu,
  type TitleBarMenuState,
} from '../buildTitleBarMenu/buildTitleBarMenu'
import { setComposerViewWindow, type ComposerViewRequest } from './composerViewWindow'
import {
  readProjectWindowPreferences,
  writeProjectWindowPreferences,
} from '../windowPreferences/windowPreferences'

export type ControlledWindow = {
  window: BrowserWindow
  project: string
  projectsScreen: boolean
}

/**
 * The window renderer IPC: Pin to Top, Composer View and hidden panel tabs. All
 * are saved per project, so a reload or a later window of the project restores
 * them.
 */
export function registerWindowControls(props: {
  windowOf: (sender: Electron.WebContents) => ControlledWindow | undefined
  userDataDirectory: string
  onReloadHost?: (window: BrowserWindow) => void
}): void {
  const windowOf = (sender: Electron.WebContents): ControlledWindow => {
    const target = props.windowOf(sender)
    if (!target) throw new Error('Invalid window')
    return target
  }
  // The Projects screen is not a project, so its state is not saved.
  const projectOf = (target: ControlledWindow): string | undefined =>
    target.projectsScreen ? undefined : target.project
  /**
   * Code Inspector opens the source line while the click still belongs to the
   * preview or another window. Focus the app window and its web contents so
   * the editor can take the caret the inspector just revealed.
   */
  ipcMain.on('window:focus', (event) => {
    const target = props.windowOf(event.sender)
    if (!target) return
    if (target.window.isMinimized()) target.window.restore()
    target.window.show()
    target.window.focus()
    target.window.webContents.focus()
  })
  ipcMain.handle('window:toggle-always-on-top', (event) => {
    const target = windowOf(event.sender)
    const { window } = target
    const pinned = !window.isAlwaysOnTop()
    window.setAlwaysOnTop(pinned)
    const actual = window.isAlwaysOnTop()
    const project = projectOf(target)
    if (!project) return actual
    try {
      writeProjectWindowPreferences({
        directory: props.userDataDirectory,
        project,
        preferences: { alwaysOnTop: actual },
      })
    } catch (error) {
      window.setAlwaysOnTop(!pinned)
      throw error
    }
    return actual
  })
  ipcMain.handle('window:is-always-on-top', (event) =>
    windowOf(event.sender).window.isAlwaysOnTop(),
  )
  ipcMain.handle('window:composer-view', (event, request: ComposerViewRequest) => {
    setComposerViewWindow(windowOf(event.sender).window, request)
  })
  // Read synchronously so the page starts in the saved view, without a flash.
  ipcMain.on('window:read-composer-view', (event) => {
    const target = props.windowOf(event.sender)
    const project = target ? projectOf(target) : undefined
    event.returnValue = project
      ? readProjectWindowPreferences({
          directory: props.userDataDirectory,
          project,
        }).composerView
      : false
  })
  ipcMain.handle('window:save-composer-view', (event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid composer view')
    const project = projectOf(windowOf(event.sender))
    if (!project) return
    writeProjectWindowPreferences({
      directory: props.userDataDirectory,
      project,
      preferences: { composerView: enabled },
    })
  })
  ipcMain.on('window:read-hidden-panels', (event) => {
    const target = props.windowOf(event.sender)
    const project = target ? projectOf(target) : undefined
    event.returnValue = project
      ? readProjectWindowPreferences({
          directory: props.userDataDirectory,
          project,
        }).hiddenPanels
      : []
  })
  ipcMain.handle('window:save-hidden-panels', (event, hiddenPanels: unknown) => {
    if (
      !Array.isArray(hiddenPanels) ||
      hiddenPanels.some((id) => typeof id !== 'string' || id.length > 200) ||
      hiddenPanels.length > 50
    )
      throw new Error('Invalid hidden panels')
    const project = projectOf(windowOf(event.sender))
    if (!project) return
    writeProjectWindowPreferences({
      directory: props.userDataDirectory,
      project,
      preferences: { hiddenPanels: hiddenPanels as string[] },
    })
  })
  ipcMain.on('window:title-menu', (event, state?: TitleBarMenuState) => {
    const window = props.windowOf(event.sender)?.window
    if (!window) return
    const { items } = buildTitleBarMenu({
      ...state,
      onAction: (action) => window.webContents.send('window:title-menu-action', action),
      onReload: () => props.onReloadHost?.(window),
    })
    Menu.buildFromTemplate(items).popup({ window })
  })
  ipcMain.on('window:reload-host', (event) => {
    const window = props.windowOf(event.sender)?.window
    if (window) props.onReloadHost?.(window)
  })
}
