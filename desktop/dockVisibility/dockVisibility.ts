import { app } from 'electron'

/**
 * On macOS Agent Center keeps running in the menu bar with no windows open.
 * The Dock icon shows only while a window is open, so a closed Agent Center
 * runs in the background like a menu bar app.
 */
export function syncDockVisibility(props: { windowCount: number }): void {
  if (process.platform !== 'darwin' || !app.dock) return
  if (props.windowCount > 0) void app.dock.show().catch(() => undefined)
  else app.dock.hide()
}
