import type { WebContentsView } from 'electron'
import { randomUUID } from 'node:crypto'
import type { AppWindow } from '../appWindows/appWindow'
import { readPreviewPopupAction } from '../previewPopup/previewPopup'
import { createPreviewContents, POPUP_ADOPT_TIMEOUT_MS } from './previewViews'

/**
 * Pages that open in a Browser panel tab without the user adding one: OAuth
 * popups and tabs an agent opens. Each waits in `pendingPopups` until the
 * workspace dock adds a tab for it and adopts it (`preview:create`).
 */

/** Takes the waiting page a new preview tab adopts, if `id` names one. */
export function takePendingPopup(
  target: AppWindow,
  id: string,
): WebContentsView | undefined {
  const key = [...target.pendingPopups.keys()].find((item) => id.endsWith(`-${item}`))
  if (!key) return undefined
  const popup = target.pendingPopups.get(key)
  target.pendingPopups.delete(key)
  return popup
}

/**
 * Like VS Code's integrated browser: a popup becomes an in-app tab that keeps
 * its `window.opener`, so OAuth can post back and close it.
 */
export function openPopupsAsTabs(
  target: AppWindow,
  props: { openerId: string; view: WebContentsView; session: () => Electron.Session },
): void {
  const { window, pendingPopups } = target
  props.view.webContents.setWindowOpenHandler(({ url, disposition }) => {
    const { action } = readPreviewPopupAction({ url, disposition })
    if (action === 'deny') return { action: 'deny' }
    // Cmd-click: add a tab that stays in the background and loads when shown,
    // like a browser. No opener is kept, so no popup window is needed.
    if (action === 'background-tab') {
      window.webContents.send('preview:popup-tab', {
        openerId: props.openerId,
        panelId: randomUUID(),
        url,
        background: true,
      })
      return { action: 'deny' }
    }
    return {
      action: 'allow',
      outlivesOpener: true,
      createWindow: (options) => {
        const panelId = randomUUID()
        const popup = createPreviewContents({
          session: props.session(),
          // Electron passes the popup's own contents here; typed loosely upstream.
          webContents: (options as Electron.WebContentsViewConstructorOptions)
            .webContents,
        })
        pendingPopups.set(panelId, popup)
        setTimeout(() => {
          if (pendingPopups.get(panelId) !== popup) return
          pendingPopups.delete(panelId)
          if (!popup.webContents.isDestroyed()) popup.webContents.close()
        }, POPUP_ADOPT_TIMEOUT_MS)
        window.webContents.send('preview:popup-tab', {
          openerId: props.openerId,
          panelId,
          url,
        })
        return popup.webContents
      },
    }
  })
}

/**
 * Opens a Browser panel tab for an agent, so the tab behaves exactly like one
 * the user opened.
 */
export async function openAgentBrowserTab(
  target: AppWindow,
  props: { url: string; session: Electron.Session },
): Promise<{ tabId: string }> {
  if (target.closing || target.window.isDestroyed())
    throw new Error('The window is closing.')
  const panelId = randomUUID()
  const view = createPreviewContents({ session: props.session })
  target.pendingPopups.set(panelId, view)
  void view.webContents.loadURL(props.url).catch(() => undefined)
  target.window.webContents.send('preview:agent-tab', { panelId, url: props.url })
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

const FOCUS_TAB_TIMEOUT_MS = 2_000

/**
 * Asks the renderer to reveal and activate an existing Browser panel tab so
 * hidden tabs get non-zero bounds for clicks and native file pickers without
 * stealing macOS foreground focus from the user.
 */
export async function focusAgentBrowserTab(
  target: AppWindow,
  props: { tabId: string },
): Promise<{
  visible: boolean
  bounds: { x: number; y: number; width: number; height: number }
}> {
  const view = target.views.get(props.tabId)
  if (!view || view.webContents.isDestroyed())
    throw new Error(`Browser tab "${props.tabId}" is no longer open.`)
  if (!target.closing && !target.window.isDestroyed())
    target.window.webContents.send('preview:focus-tab', { tabId: props.tabId })
  const deadline = Date.now() + FOCUS_TAB_TIMEOUT_MS
  while (Date.now() < deadline && !view.webContents.isDestroyed()) {
    const bounds = view.getBounds()
    if (view.getVisible() && bounds.width > 0 && bounds.height > 0)
      return { visible: true, bounds }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return {
    visible: !view.webContents.isDestroyed() && view.getVisible(),
    bounds: view.webContents.isDestroyed()
      ? { x: 0, y: 0, width: 0, height: 0 }
      : view.getBounds(),
  }
}
