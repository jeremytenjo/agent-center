import { useEffect, useState, type CSSProperties } from 'react'

type VisualViewportState = {
  /** Height in px when the virtual keyboard is open, or null to use `h-dvh`. */
  height: number | null
  keyboardOpen: boolean
  /**
   * Inline style for the full-screen column. While the keyboard is open it
   * pins the column to the visual viewport: iOS ignores
   * `interactive-widget=resizes-content` and pans the visual viewport down
   * (`offsetTop`) to reveal the focused field, so a column sized to the
   * visual viewport but left at the top of the layout viewport would float
   * above the keyboard with its header scrolled off screen.
   */
  style: CSSProperties | undefined
}

/**
 * Tracks `window.visualViewport` so iOS Safari and standalone PWAs keep the
 * chat header and composer anchored cleanly when the virtual keyboard opens.
 */
export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    height: null,
    keyboardOpen: false,
    style: undefined,
  })

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return

    const update = () => {
      const keyboardOpen = window.innerHeight - viewport.height > 100
      const height = keyboardOpen ? Math.round(viewport.height) : null
      const offsetTop = keyboardOpen ? Math.max(0, Math.round(viewport.offsetTop)) : 0
      setState((previous) => {
        const previousTop = previous.style?.top ?? 0
        if (
          previous.height === height &&
          previous.keyboardOpen === keyboardOpen &&
          previousTop === offsetTop
        )
          return previous
        return {
          height,
          keyboardOpen,
          style:
            height === null
              ? undefined
              : { position: 'fixed', left: 0, right: 0, top: offsetTop, height },
        }
      })
    }

    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])

  return state
}
