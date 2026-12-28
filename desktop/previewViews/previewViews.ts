import { WebContentsView } from 'electron'
import type { AppWindow } from '../appWindows/appWindow'
import { cancelPreviewHide } from '../previewHandoff/previewHandoff'

/** How long a popup or agent tab waits for the workspace to adopt it. */
export const POPUP_ADOPT_TIMEOUT_MS = 15_000

/** A sandboxed view for a preview page, in the project's preview session. */
export function createPreviewContents(props: {
  session: Electron.Session
  /** The popup's own contents, when Electron created them for `window.open`. */
  webContents?: Electron.WebContents
}): WebContentsView {
  return new WebContentsView({
    webPreferences: {
      session: props.session,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
    ...(props.webContents ? { webContents: props.webContents } : {}),
  })
}

/**
 * Closes a page the way a browser closes a tab: its beforeunload, pagehide
 * and unload handlers run first. Sites save state there; Discord, for one,
 * writes its login token back to localStorage only when the page unloads, so
 * a page destroyed without unloading (a plain `close()`) signs the person out
 * on the next launch. A page that asks to stay open is closed anyway.
 */
export function closePageContents(contents: Electron.WebContents): Promise<void> {
  if (contents.isDestroyed()) return Promise.resolve()
  return new Promise((resolve) => {
    contents.once('destroyed', () => resolve())
    contents.on('will-prevent-unload', (event) => event.preventDefault())
    contents.close({ waitForBeforeUnload: true })
  })
}

export function closeViews(target: AppWindow): void {
  target.views.forEach((view) => {
    cancelPreviewHide(view)
    if (!target.window.isDestroyed()) target.window.contentView.removeChildView(view)
    void closePageContents(view.webContents)
  })
  target.views.clear()
  target.previewEmulations.clear()
}

export function removePreview(target: AppWindow, id: string): void {
  const { window, views, previewEmulations } = target
  previewEmulations.delete(id)
  const view = views.get(id)
  if (!view) return
  cancelPreviewHide(view)
  window.contentView.removeChildView(view)
  void closePageContents(view.webContents)
  views.delete(id)
}

export function applyPreviewEmulation(
  target: AppWindow,
  id: string,
  view: WebContentsView,
): void {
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

export function sendPreviewState(
  target: AppWindow,
  id: string,
  view: WebContentsView,
): void {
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
