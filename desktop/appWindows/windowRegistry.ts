import { app } from 'electron'
import type { IpcEvent, IpcSenders } from '../ipcRoutes/ipcRoute'
import type { AppWindow } from './appWindow'

export type WindowRegistry = ReturnType<typeof createWindowRegistry>

/** The open Agent Center windows, most recently focused first. */
export function createWindowRegistry() {
  const windows = new Set<AppWindow>()
  let focusOrder: AppWindow[] = []

  const live = (): AppWindow[] =>
    [...windows].filter((item) => !item.window.isDestroyed())
  const windowFor = (sender: Electron.WebContents): AppWindow | undefined =>
    live().find((item) => item.window.webContents === sender)
  /** The sending window, when the message comes from its own project page. */
  const pageFrame = (event: IpcEvent): AppWindow | undefined => {
    const target = windowFor(event.sender)
    if (
      !target?.project ||
      !target.serverUrl ||
      !event.senderFrame?.url.startsWith(target.serverUrl + '/')
    )
      return undefined
    return target
  }
  /** Like `pageFrame`, but not once the window has started closing. */
  const appFrame = (event: IpcEvent): AppWindow | undefined => {
    const target = pageFrame(event)
    return target && !target.closing ? target : undefined
  }
  const senders: IpcSenders<AppWindow> = {
    window: (event) => windowFor(event.sender),
    appFrame,
    pageFrame,
    projectsScreen: (event) => {
      const target = windowFor(event.sender)
      return target?.projectsScreen ? target : undefined
    },
  }

  return {
    /** Every window, including destroyed ones whose servers may still be stopping. */
    all: (): AppWindow[] => [...windows],
    live,
    windowFor,
    appFrame,
    senders,
    add(target: AppWindow): void {
      windows.add(target)
      focusOrder = [target, ...focusOrder.filter((item) => item !== target)]
    },
    focused(target: AppWindow): void {
      focusOrder = [target, ...focusOrder.filter((item) => item !== target)]
    },
    remove(target: AppWindow): void {
      windows.delete(target)
      focusOrder = focusOrder.filter((item) => item !== target)
    },
    projectWindow: (directory: string): AppWindow | undefined =>
      live().find((item) => !item.projectsScreen && item.project === directory),
    projectsWindow: (): AppWindow | undefined =>
      live().find((item) => item.projectsScreen),
    recent: (): AppWindow | undefined =>
      focusOrder.find((item) => !item.window.isDestroyed()) ?? live()[0],
    recentProject: (): AppWindow | undefined =>
      focusOrder.find((item) => !item.window.isDestroyed() && !item.projectsScreen) ??
      live().find((item) => !item.projectsScreen),
    focus(target: AppWindow): void {
      if (target.window.isMinimized()) target.window.restore()
      if (process.platform === 'darwin') app.focus({ steal: true })
      target.window.show()
      target.window.focus()
    },
    sendToAll(channel: string, ...args: unknown[]): void {
      for (const item of live()) item.window.webContents.send(channel, ...args)
    },
  }
}
