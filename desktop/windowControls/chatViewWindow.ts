import type { BrowserWindow, Rectangle } from 'electron'

/** The narrowest window Chat View leaves, matching the agents rail. */
export const chatViewMinWidth = 300

type SavedFrame = { bounds: Rectangle; maximized: boolean }

/** The frame each window had before Chat View narrowed it. */
const savedFrames = new WeakMap<BrowserWindow, SavedFrame>()

/**
 * Windows that reopened in Chat View while their saved frame was maximized.
 * They open unmaximized so Chat View can narrow them; leaving Chat View
 * maximizes them again.
 */
const reopenMaximized = new WeakSet<BrowserWindow>()

/** Records that `window` reopened in Chat View from a maximized frame. */
export function markChatViewReopenMaximized(props: { window: BrowserWindow }): void {
  reopenMaximized.add(props.window)
}

export type ChatViewRequest = { enabled: false } | { enabled: true; width: number }

/** Whether Chat View is currently narrowing `window`. */
export function isChatViewWindow(props: { window: BrowserWindow }): {
  active: boolean
} {
  return { active: savedFrames.has(props.window) }
}

/**
 * Narrows the window while Chat View is on, and restores the frame it had
 * before when turned off. It uses the size the person last gave Chat View
 * (`savedSize`), or else the agents rail's width with the current height.
 * Position stays.
 */
export function setChatViewWindow(
  window: BrowserWindow,
  request: ChatViewRequest,
  options: { savedSize?: { width: number; height: number } } = {},
): void {
  if (!request.enabled) {
    const saved = savedFrames.get(window)
    if (!saved) {
      if (reopenMaximized.delete(window)) window.maximize()
      return
    }
    savedFrames.delete(window)
    if (window.isMaximized()) window.unmaximize()
    window.setBounds(saved.bounds)
    if (saved.maximized) window.maximize()
    return
  }
  if (!Number.isFinite(request.width)) throw new Error('Invalid chat view width')
  if (!savedFrames.has(window)) {
    savedFrames.set(window, {
      bounds: window.getBounds(),
      maximized: window.isMaximized() || reopenMaximized.has(window),
    })
  }
  reopenMaximized.delete(window)
  if (window.isMaximized()) window.unmaximize()
  const bounds = window.getBounds()
  const saved = options.savedSize
  window.setBounds({
    ...bounds,
    width: Math.round(Math.max(chatViewMinWidth, saved?.width ?? request.width)),
    ...(saved ? { height: Math.round(saved.height) } : {}),
  })
}
