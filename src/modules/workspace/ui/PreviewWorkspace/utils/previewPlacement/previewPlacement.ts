const POPUP_SELECTOR =
  '[role=dialog][data-state=open], [role=alertdialog][data-state=open], .dv-context-menu, [role=menu][data-state=open], [role=listbox][data-state=open]'

/** The screen rectangle a native preview view is placed at. */
export const boundsOf = (rect: DOMRect) => ({
  x: rect.x,
  y: rect.y,
  width: rect.width,
  height: rect.height,
})

/**
 * Where the preview's placeholder element is on screen, whether the native view
 * may show there, and whether an open popup covers it.
 */
export function previewPlacement(props: { element: HTMLElement; panelVisible: boolean }) {
  const { element } = props
  const dragging = document.body.hasAttribute('data-workspace-dragging')
  const rect = element.getBoundingClientRect()
  const previewVisible =
    props.panelVisible &&
    !dragging &&
    rect.width > 0 &&
    rect.height > 0 &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== 'hidden'
  // Hidden because another tab of the same dock took its place (the dock
  // itself is still on screen), so the main process may keep the page
  // painted until the replacing tab's preview shows.
  const dockHost = element.closest('.dv-render-overlay')?.parentElement
  const handoff =
    !previewVisible &&
    !dragging &&
    dockHost != null &&
    dockHost.getClientRects().length > 0 &&
    getComputedStyle(dockHost).visibility !== 'hidden'
  const hasOverlappingPopup =
    previewVisible &&
    Array.from(document.querySelectorAll(POPUP_SELECTOR)).some((popup) => {
      const bounds = popup.getBoundingClientRect()
      return (
        bounds.width > 0 &&
        bounds.height > 0 &&
        bounds.right > rect.left &&
        bounds.left < rect.right &&
        bounds.bottom > rect.top &&
        bounds.top < rect.bottom
      )
    })
  return { rect, previewVisible, handoff, hasOverlappingPopup }
}
