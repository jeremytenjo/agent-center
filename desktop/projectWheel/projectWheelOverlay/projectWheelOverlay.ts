import type { Rectangle } from 'electron'

import type {
  HoldModifier,
  Point,
  ProjectWheelOpening,
  ProjectWheelSnapshot,
} from '../../../src/modules/projectWheel/core/projectWheelTypes'

/** The part of a BrowserWindow the overlay uses, so tests can pass a fake. */
export type OverlayWindowLike = {
  isDestroyed: () => boolean
  isVisible: () => boolean
  setBounds: (bounds: Rectangle) => void
  show: () => void
  focus: () => void
  hide: () => void
  destroy: () => void
  on: (event: 'blur', listener: () => void) => void
  webContents: { send: (channel: string, ...args: unknown[]) => void }
}

/** How long the wheel takes to fade out before its window hides. */
export const OVERLAY_CLOSE_MS = 100

/**
 * The overlay window's lifecycle. It is created once and kept hidden between
 * activations so opening only moves it, sends the state and shows it. It opens
 * over the display under the cursor, and losing focus closes it.
 */
export function createProjectWheelOverlay(props: {
  createWindow: () => { window: OverlayWindowLike; ready: Promise<void> }
  cursorDisplay: () => { cursor: Point; bounds: Rectangle }
  /** True when the loaded page is out of date and the window should be made again. */
  stale?: () => boolean
  closeDelayMs?: number
  /** Called once each time an open wheel starts closing, however it closes. */
  onClose?: () => void
}) {
  let current: { window: OverlayWindowLike; ready: Promise<void> } | undefined
  let open = false
  let hideTimer: ReturnType<typeof setTimeout> | undefined
  // Each opening has a number, so a slow page load never shows an old one.
  let opening = 0

  const live = (): OverlayWindowLike | undefined =>
    current && !current.window.isDestroyed() ? current.window : undefined

  const ensure = (): { window: OverlayWindowLike; ready: Promise<void> } => {
    if (current && !current.window.isDestroyed() && props.stale?.()) {
      current.window.destroy()
      current = undefined
    }
    if (!current || current.window.isDestroyed()) {
      const created = props.createWindow()
      created.window.on('blur', () => close())
      current = created
    }
    return current
  }

  const close = (): void => {
    const window = live()
    if (!open || !window) return
    open = false
    props.onClose?.()
    window.webContents.send('projectWheel:close')
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(() => {
      hideTimer = undefined
      if (!open && !window.isDestroyed()) window.hide()
    }, props.closeDelayMs ?? OVERLAY_CLOSE_MS)
  }

  return {
    /** Creates and loads the window ahead of the first activation. */
    prepare(): void {
      ensure()
    },
    async open(request: {
      snapshot: ProjectWheelSnapshot
      holdModifiers: HoldModifier[]
    }): Promise<void> {
      const id = ++opening
      const { window, ready } = ensure()
      await ready
      if (id !== opening || window.isDestroyed()) return
      if (hideTimer) clearTimeout(hideTimer)
      hideTimer = undefined
      const { cursor, bounds } = props.cursorDisplay()
      window.setBounds(bounds)
      const payload: ProjectWheelOpening = {
        snapshot: request.snapshot,
        cursor: { x: cursor.x - bounds.x, y: cursor.y - bounds.y },
        size: { width: bounds.width, height: bounds.height },
        holdModifiers: request.holdModifiers,
      }
      window.webContents.send('projectWheel:open', payload)
      open = true
      window.show()
      window.focus()
    },
    update(snapshot: ProjectWheelSnapshot): void {
      if (open) live()?.webContents.send('projectWheel:state', snapshot)
    },
    cycle(step: 1 | -1): void {
      if (open) live()?.webContents.send('projectWheel:cycle', step)
    },
    close,
    isOpen: (): boolean => open,
    /** Whether IPC from `contents` comes from the overlay's own page. */
    owns: (contents: unknown): boolean => {
      const window = live()
      return Boolean(window && window.webContents === contents)
    },
    dispose(): void {
      open = false
      opening++
      if (hideTimer) clearTimeout(hideTimer)
      live()?.destroy()
      current = undefined
    },
  }
}
