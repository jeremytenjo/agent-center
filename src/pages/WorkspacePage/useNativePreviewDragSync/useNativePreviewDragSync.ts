import { useEffect } from 'react'

/** Hides native previews while a dock tab is dragged, so the drop targets under them stay reachable. */
export function useNativePreviewDragSync(dockElement: {
  current: HTMLDivElement | null
}) {
  useEffect(() => {
    // Native previews float above the layout and block tab drop targets, so
    // they are hidden while a tab is dragged. Sash resizing leaves them
    // visible: hiding a preview for every resize fires visibilitychange in the
    // page and makes it reflow or re-fetch its content.
    let sashDragging = false
    const updatePreview = (): void => {
      window.dispatchEvent(new Event('workspace-preview-update'))
    }
    const startTabDrag = (): void => {
      document.body.setAttribute('data-workspace-dragging', '')
      updatePreview()
    }
    const endTabDrag = (): void => {
      document.body.removeAttribute('data-workspace-dragging')
      updatePreview()
    }
    const pointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Element) || !event.target.closest('.dv-sash')) return
      sashDragging = true
      updatePreview()
    }
    const pointerEnd = (): void => {
      if (!sashDragging) return
      sashDragging = false
      updatePreview()
    }
    const dragStart = (event: DragEvent): void => {
      if (event.target instanceof Element && dockElement.current?.contains(event.target))
        startTabDrag()
    }
    document.addEventListener('dragstart', dragStart, true)
    document.addEventListener('dragend', endTabDrag, true)
    document.addEventListener('drop', endTabDrag, true)
    document.addEventListener('pointerdown', pointerDown, true)
    window.addEventListener('pointerup', pointerEnd, true)
    window.addEventListener('pointercancel', pointerEnd, true)
    window.addEventListener('blur', endTabDrag)
    return () => {
      endTabDrag()
      document.removeEventListener('dragstart', dragStart, true)
      document.removeEventListener('dragend', endTabDrag, true)
      document.removeEventListener('drop', endTabDrag, true)
      document.removeEventListener('pointerdown', pointerDown, true)
      window.removeEventListener('pointerup', pointerEnd, true)
      window.removeEventListener('pointercancel', pointerEnd, true)
      window.removeEventListener('blur', endTabDrag)
    }
  }, [])
}
