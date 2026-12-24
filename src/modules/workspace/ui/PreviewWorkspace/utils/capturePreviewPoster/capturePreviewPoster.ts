import type { RefObject } from 'react'

/** The frozen frame shown under a popup while the native view is hidden. */
export type PreviewPoster = {
  capturing: RefObject<boolean>
  generation: RefObject<number>
  overlayOpen: RefObject<boolean>
  poster: RefObject<string>
  setPoster: (data: string) => void
}

/**
 * Captures the native page before hiding the view. The frozen frame sits under
 * the React popup so the page does not flash to an empty panel. A capture that
 * a newer one replaced, or that finishes after the popup closed, is dropped.
 */
export function capturePreviewPoster(props: {
  id: string
  poster: PreviewPoster
  capturePreview: (id: string) => Promise<string>
  isDisposed: () => boolean
  /** Runs once the capture settles while the popup is still open. */
  onStillCovered: () => void
}): void {
  const { poster } = props
  poster.capturing.current = true
  const generation = ++poster.generation.current
  const current = (): boolean =>
    !props.isDisposed() && generation === poster.generation.current
  void props
    .capturePreview(props.id)
    .then((data) => {
      if (!current() || !poster.overlayOpen.current || !data) return
      poster.poster.current = data
      poster.setPoster(data)
    })
    .catch(() => undefined)
    .finally(() => {
      if (!current()) return
      poster.capturing.current = false
      if (poster.overlayOpen.current) props.onStillCovered()
    })
}
