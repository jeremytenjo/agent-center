import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

const storageKey = 'ac:source-control-width'
export const sourceControlMinWidth = 400
const defaultWidth = 576

/** The widest the drawer may be: it always leaves some of the page in view. */
export const sourceControlMaxWidth = (): number =>
  typeof window === 'undefined'
    ? 1200
    : Math.max(sourceControlMinWidth, window.innerWidth - 120)

const clamp = (value: number): number =>
  Math.round(Math.max(sourceControlMinWidth, Math.min(value, sourceControlMaxWidth())))

/**
 * The source control drawer's width: restored from local storage, kept within
 * the window, and resized by dragging its left edge or with the arrow, Home
 * and End keys.
 */
export function useSourceControlWidth(): {
  width: number
  startResize: (event: ReactPointerEvent<HTMLDivElement>) => void
  resizeWithKeyboard: (event: ReactKeyboardEvent<HTMLDivElement>) => void
} {
  const [width, setWidth] = useState(() => {
    try {
      const stored = Number(window.localStorage.getItem(storageKey))
      return clamp(Number.isFinite(stored) && stored > 0 ? stored : defaultWidth)
    } catch {
      return defaultWidth
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, String(width))
    } catch {
      /* optional */
    }
  }, [width])
  useEffect(() => {
    const onResize = (): void => setWidth((current) => clamp(current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = width
    const onMove = (move: PointerEvent): void =>
      setWidth(clamp(startWidth - (move.clientX - startX)))
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const next: Record<string, (current: number) => number> = {
      ArrowLeft: (current) => current + 16,
      ArrowRight: (current) => current - 16,
      Home: () => sourceControlMinWidth,
      End: () => sourceControlMaxWidth(),
    }
    const change = next[event.key]
    if (!change) return
    event.preventDefault()
    setWidth((current) => clamp(change(current)))
  }

  return { width, startResize, resizeWithKeyboard }
}
