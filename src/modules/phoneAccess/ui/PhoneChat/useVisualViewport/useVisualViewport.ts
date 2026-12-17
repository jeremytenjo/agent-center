import { useEffect, useState } from 'react'

type VisualViewportState = {
  /** Height in px when the virtual keyboard is open, or null to use `h-dvh`. */
  height: number | null
  keyboardOpen: boolean
}

/**
 * Tracks `window.visualViewport` so iOS Safari and standalone PWAs keep the
 * chat header and composer anchored cleanly when the virtual keyboard opens.
 */
export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    height: null,
    keyboardOpen: false,
  })

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return

    const update = () => {
      const keyboardOpen = window.innerHeight - viewport.height > 100
      setState({
        height: keyboardOpen ? Math.round(viewport.height) : null,
        keyboardOpen,
      })
      if (keyboardOpen && window.scrollY > 0) {
        window.scrollTo(0, 0)
      }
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
