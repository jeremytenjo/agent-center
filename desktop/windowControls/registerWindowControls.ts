import { ipcMain, type BrowserWindow } from 'electron'
import { setComposerViewWindow, type ComposerViewRequest } from './composerViewWindow'
import { writeWindowPreferences } from '../windowPreferences/windowPreferences'

/** The window renderer IPC: Pin to Top and Composer View. */
export function registerWindowControls(props: {
  windowOf: (sender: Electron.WebContents) => BrowserWindow | undefined
  userDataDirectory: string
}): void {
  const windowOf = (sender: Electron.WebContents): BrowserWindow => {
    const window = props.windowOf(sender)
    if (!window) throw new Error('Invalid window')
    return window
  }
  ipcMain.handle('window:toggle-always-on-top', (event) => {
    const window = windowOf(event.sender)
    const pinned = !window.isAlwaysOnTop()
    window.setAlwaysOnTop(pinned)
    const actual = window.isAlwaysOnTop()
    try {
      writeWindowPreferences({
        directory: props.userDataDirectory,
        alwaysOnTop: actual,
      })
    } catch (error) {
      window.setAlwaysOnTop(!pinned)
      throw error
    }
    return actual
  })
  ipcMain.handle('window:is-always-on-top', (event) =>
    windowOf(event.sender).isAlwaysOnTop(),
  )
  ipcMain.handle('window:composer-view', (event, request: ComposerViewRequest) => {
    setComposerViewWindow(windowOf(event.sender), request)
  })
}
