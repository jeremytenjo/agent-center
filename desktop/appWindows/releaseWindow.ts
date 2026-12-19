import { stopProjectServer } from '../startProjectServer/startProjectServer'
import { closeViews } from '../previewViews/previewViews'
import { clearLaunchCover, clearProjectTransition } from '../windowCovers/windowCovers'
import type { AppWindow } from './appWindow'

/**
 * What a window holds lives in its `AppWindow` fields. Closing, a host
 * restart and a closed window all release it through these two functions, so
 * something a window gains later is released everywhere at once.
 */

/** Closes the native views over the window's page: previews, popups and covers. */
export function releasePage(target: AppWindow): void {
  closeViews(target)
  for (const popup of target.pendingPopups.values())
    if (!popup.webContents.isDestroyed()) popup.webContents.close()
  target.pendingPopups.clear()
  clearProjectTransition(target)
  clearLaunchCover(target)
}

/** Stops the window's project server and forgets its address and tokens. */
export async function stopServer(target: AppWindow): Promise<void> {
  const child = target.server
  const url = target.serverUrl
  target.server = undefined
  target.serverUrl = undefined
  target.browserControlToken = undefined
  target.publishingHostToken = undefined
  await stopProjectServer({ server: child, url })
}

/** Releases the page's views and stops the project server. */
export async function releaseWindow(target: AppWindow): Promise<void> {
  releasePage(target)
  await stopServer(target)
}
