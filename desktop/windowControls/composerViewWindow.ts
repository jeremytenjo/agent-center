import type { BrowserWindow, Rectangle } from 'electron'

/** The narrowest window Composer View leaves, matching the agents rail. */
export const composerViewMinWidth = 300

type SavedFrame = { bounds: Rectangle; maximized: boolean }

/** The frame each window had before Composer View narrowed it. */
const savedFrames = new WeakMap<BrowserWindow, SavedFrame>()

export type ComposerViewRequest = { enabled: false } | { enabled: true; width: number }

/** Whether Composer View is currently narrowing `window`. */
export function isComposerViewWindow(props: { window: BrowserWindow }): {
  active: boolean
} {
  return { active: savedFrames.has(props.window) }
}

/**
 * Narrows the window to the agents rail's width while Composer View is on, and
 * restores the frame it had before when turned off. Height and position stay.
 */
export function setComposerViewWindow(
  window: BrowserWindow,
  request: ComposerViewRequest,
): void {
  if (!request.enabled) {
    const saved = savedFrames.get(window)
    if (!saved) return
    savedFrames.delete(window)
    if (window.isMaximized()) window.unmaximize()
    window.setBounds(saved.bounds)
    if (saved.maximized) window.maximize()
    return
  }
  if (!Number.isFinite(request.width)) throw new Error('Invalid composer view width')
  if (!savedFrames.has(window)) {
    savedFrames.set(window, {
      bounds: window.getBounds(),
      maximized: window.isMaximized(),
    })
  }
  if (window.isMaximized()) window.unmaximize()
  const bounds = window.getBounds()
  window.setBounds({
    ...bounds,
    width: Math.round(Math.max(composerViewMinWidth, request.width)),
  })
}
