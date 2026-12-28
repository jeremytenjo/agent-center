import type { WebContentsView } from 'electron'

import { cancelPreviewHide } from '../previewHandoff/previewHandoff'
import { closePageContents } from '../previewViews/previewViews'
import { flushWebSession } from '../sessionPersistence/sessionPersistence'
import type { AppWindow } from './appWindow'

const UNLOAD_TIMEOUT_MS = 1500

type UnloadTarget = Pick<
  AppWindow,
  'window' | 'views' | 'pendingPopups' | 'previewEmulations'
>

/**
 * Unloads every preview and popup in the windows (`closePageContents`),
 * waiting up to a bound for their handlers, and closes whatever is still open
 * after it.
 */
export async function unloadPages(props: {
  targets: UnloadTarget[]
  timeoutMs?: number
}): Promise<void> {
  const views: WebContentsView[] = []
  for (const target of props.targets) {
    for (const view of [...target.views.values(), ...target.pendingPopups.values()]) {
      cancelPreviewHide(view)
      if (!target.window.isDestroyed()) target.window.contentView.removeChildView(view)
      views.push(view)
    }
    target.views.clear()
    target.pendingPopups.clear()
    target.previewEmulations.clear()
  }
  if (!views.length) return
  await Promise.race([
    Promise.all(views.map((view) => closePageContents(view.webContents))),
    new Promise((resolve) => setTimeout(resolve, props.timeoutMs ?? UNLOAD_TIMEOUT_MS)),
  ])
  for (const view of views) if (!view.webContents.isDestroyed()) view.webContents.close()
}

/**
 * Before Agent Center exits: unload the pages so what they save on unload
 * reaches storage, then write cookies and site storage to disk.
 */
export async function unloadPagesAndFlush(props: {
  targets: UnloadTarget[]
  sessions: Electron.Session[]
}): Promise<void> {
  await unloadPages({ targets: props.targets }).catch(() => undefined)
  await Promise.all(
    props.sessions.map((current) => flushWebSession({ session: current })),
  )
}
