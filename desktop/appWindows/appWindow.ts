import type { BrowserWindow, WebContentsView } from 'electron'
import type { ChildProcess } from 'node:child_process'
import { ipcRouteFor } from '../ipcRoutes/ipcRoute'
import type { createProjectSwitchQueue } from '../projects/projectIsolation/projectIsolation'

/**
 * Every project opens in its own window with its own Agent Center server and
 * preview views. The Projects screen is a window too.
 */
export type AppWindow = {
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

/** Builds an IPC route served to Agent Center windows. */
export const appRoute = ipcRouteFor<AppWindow>()

/** Closes the active tab in `target`, naming the focused preview when one has focus. */
export function closeActiveTabInWindow(target: AppWindow | undefined): void {
  if (!target || target.window.isDestroyed()) return
  for (const [id, view] of target.views) {
    if (!view.webContents.isDestroyed() && view.webContents.isFocused()) {
      target.window.webContents.focus()
      target.window.webContents.send('preview:close-tab-request', { id })
      return
    }
  }
  target.window.webContents.send('app:close-active-tab')
}
