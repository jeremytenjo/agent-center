import type { BaseWindow, Rectangle, WebContents, WebContentsView } from 'electron'

/** How long a preview whose tab was switched away waits for its replacement. */
const HANDOFF_WAIT_MS = 120
/** How long the outgoing page stays under the incoming one while it draws. */
const HANDOFF_PAINT_MS = 150

export type PreviewHost = {
  window: BaseWindow & { webContents: WebContents }
  views: Map<string, WebContentsView>
  /** Views that cover the whole window and must stay above every preview. */
  covers: () => (WebContentsView | undefined)[]
}

const pendingHides = new WeakMap<WebContentsView, ReturnType<typeof setTimeout>>()

export function cancelPreviewHide(view: WebContentsView): void {
  const timer = pendingHides.get(view)
  if (timer === undefined) return
  clearTimeout(timer)
  pendingHides.delete(view)
}

function hide(host: PreviewHost, view: WebContentsView): void {
  cancelPreviewHide(view)
  if (view.webContents.isDestroyed()) return
  view.setVisible(false)
  // A hidden preview can keep keyboard focus, so an editor revealed in the
  // app UI would show the caret only after a click. Return focus to the
  // window content when the preview steps aside, but only inside the
  // focused window: focusing web contents also raises its window, and
  // bounds updates arrive while the person works in another window.
  const { window } = host
  if (!window.isDestroyed() && window.isFocused() && view.webContents.isFocused())
    window.webContents.focus()
}

function scheduleHide(host: PreviewHost, view: WebContentsView, delay: number): void {
  cancelPreviewHide(view)
  pendingHides.set(
    view,
    setTimeout(() => {
      pendingHides.delete(view)
      if (!host.window.isDestroyed()) hide(host, view)
    }, delay),
  )
}

function overlaps(a: Rectangle, b: Rectangle): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  )
}

/**
 * Applies a preview's measured bounds and visibility. A tab switch shows the
 * incoming page above the outgoing one first and hides the outgoing page only
 * after the incoming one has had time to draw, so the panel never flashes
 * empty. Unchanged updates touch nothing native.
 */
export function applyPreviewBounds(props: {
  host: PreviewHost
  view: WebContentsView
  bounds: Rectangle
  visible: unknown
  /** Hidden because another tab of the same dock took its place. */
  handoff?: unknown
}): void {
  const { host, view } = props
  const bounds = {
    x: Math.round(props.bounds.x),
    y: Math.round(props.bounds.y),
    width: Math.max(0, Math.round(props.bounds.width)),
    height: Math.max(0, Math.round(props.bounds.height)),
  }
  const current = view.getBounds()
  const moved =
    current.x !== bounds.x ||
    current.y !== bounds.y ||
    current.width !== bounds.width ||
    current.height !== bounds.height
  if (!props.visible) {
    if (moved) view.setBounds(bounds)
    if (!view.getVisible()) return
    if (props.handoff) scheduleHide(host, view, HANDOFF_WAIT_MS)
    else hide(host, view)
    return
  }
  cancelPreviewHide(view)
  if (view.getVisible()) {
    if (moved) view.setBounds(bounds)
    return
  }
  view.setBounds(bounds)
  const { contentView } = host.window
  contentView.addChildView(view)
  for (const cover of host.covers())
    if (cover && contentView.children.includes(cover)) contentView.addChildView(cover)
  view.setVisible(true)
  // A page hidden and shown again in quick succession can stay unpainted.
  view.webContents.invalidate()
  host.views.forEach((other) => {
    if (other !== view && pendingHides.has(other) && overlaps(other.getBounds(), bounds))
      scheduleHide(host, other, HANDOFF_PAINT_MS)
  })
}
