import type { WebContentsView } from 'electron'
import { randomUUID } from 'node:crypto'
import type { AppWindow } from '../../appWindows/appWindow'

/** How long to wait for a mounted Browser panel to adopt an agent tab before falling back to a background tab. */
const AGENT_TAB_ADOPT_WAIT_MS = 600
const BACKGROUND_TAB_BOUNDS = { x: 0, y: 0, width: 1280, height: 800 }

/**
 * Opens a Browser panel tab for an agent, so the tab behaves exactly like one
 * the user opened. When no Browser panel is currently mounted (for example on
 * Settings, Personal Assistant, or Content Studio), it falls back to a hidden
 * background tab in `target.views` sharing the same Electron session so the
 * agent can still browse without pulling the user off their current page.
 */
export async function openAgentBrowserTabWithFactory(
  target: AppWindow,
  props: {
    url: string
    session: Electron.Session
    createView: (session: Electron.Session) => WebContentsView
    adoptWaitMs?: number
  },
): Promise<{ tabId: string }> {
  if (target.closing || target.window.isDestroyed())
    throw new Error('The window is closing.')
  const panelId = randomUUID()
  const view = props.createView(props.session)
  target.pendingPopups.set(panelId, view)
  void view.webContents.loadURL(props.url).catch(() => undefined)
  target.window.webContents.send('preview:agent-tab', { panelId, url: props.url })
  const deadline = Date.now() + (props.adoptWaitMs ?? AGENT_TAB_ADOPT_WAIT_MS)
  const adopted = async (): Promise<string | undefined> => {
    const entry = [...target.views.entries()].find(([, candidate]) => candidate === view)
    if (entry) return entry[0]
    if (Date.now() >= deadline || view.webContents.isDestroyed()) return undefined
    await new Promise((resolve) => setTimeout(resolve, 50))
    return adopted()
  }
  const tabId = await adopted()
  if (tabId) return { tabId }
  if (target.pendingPopups.get(panelId) === view) target.pendingPopups.delete(panelId)
  if (target.closing || target.window.isDestroyed() || view.webContents.isDestroyed()) {
    if (!view.webContents.isDestroyed()) view.webContents.close()
    throw new Error('The window closed before the agent browser tab could open.')
  }
  const backgroundId = `agent-tab-${panelId}`
  target.window.contentView.addChildView(view)
  view.setBounds(BACKGROUND_TAB_BOUNDS)
  view.setVisible(false)
  target.views.set(backgroundId, view)
  view.webContents.once('destroyed', () => {
    if (target.views.get(backgroundId) === view) target.views.delete(backgroundId)
    if (!target.window.isDestroyed()) {
      try {
        target.window.contentView.removeChildView(view)
      } catch {
        /* Already detached. */
      }
    }
  })
  return { tabId: backgroundId }
}
