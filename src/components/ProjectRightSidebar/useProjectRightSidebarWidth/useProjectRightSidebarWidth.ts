import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

export const PROJECT_RIGHT_SIDEBAR_WIDTH_KEY = 'ac:project-right-sidebar-width'
export const MIN_RIGHT_SIDEBAR_WIDTH = 340
export const MAX_RIGHT_SIDEBAR_WIDTH = 960
export const DEFAULT_RIGHT_SIDEBAR_WIDTH = 480

export function maxProjectRightSidebarWidth(): { width: number } {
  if (typeof window === 'undefined') return { width: MAX_RIGHT_SIDEBAR_WIDTH }
  return {
    width: Math.min(
      MAX_RIGHT_SIDEBAR_WIDTH,
      Math.max(MIN_RIGHT_SIDEBAR_WIDTH, window.innerWidth - 360),
    ),
  }
}

export function clampProjectRightSidebarWidth(props: { value: number }): {
  width: number
} {
  const maxWidth = maxProjectRightSidebarWidth().width
  return {
    width: Math.max(MIN_RIGHT_SIDEBAR_WIDTH, Math.min(props.value, maxWidth)),
  }
}

function dispatchPreviewUpdate(): void {
  window.dispatchEvent(new Event('workspace-preview-update'))
}

/**
 * Width state and pointer/keyboard resize handlers for the project right
 * sidebar. Persists to local storage and coordinates with native browser
 * previews during drags so Electron WebContentsViews do not swallow pointer
 * events.
 */
export function useProjectRightSidebarWidth(): {
  width: number
  maxWidth: number
  startResize: (event: ReactPointerEvent<HTMLDivElement>) => void
  resizeWithKeyboard: (event: ReactKeyboardEvent<HTMLDivElement>) => void
} {
  const [width, setWidth] = useState(() => {
    if (typeof window === 'undefined') return DEFAULT_RIGHT_SIDEBAR_WIDTH
    try {
      const stored = Number(window.localStorage.getItem(PROJECT_RIGHT_SIDEBAR_WIDTH_KEY))
      return clampProjectRightSidebarWidth({
        value:
          Number.isFinite(stored) && stored > 0
            ? stored
            : Math.min(DEFAULT_RIGHT_SIDEBAR_WIDTH, window.innerWidth * 0.42),
      }).width
    } catch {
      return DEFAULT_RIGHT_SIDEBAR_WIDTH
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(PROJECT_RIGHT_SIDEBAR_WIDTH_KEY, String(width))
    } catch {
      /* optional */
    }
  }, [width])

  useEffect(() => {
    const onResize = (): void =>
      setWidth((current) => clampProjectRightSidebarWidth({ value: current }).width)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = width
    document.body.setAttribute('data-workspace-dragging', '')
    dispatchPreviewUpdate()
    const onMove = (move: PointerEvent): void => {
      const next = clampProjectRightSidebarWidth({
        value: startWidth - (move.clientX - startX),
      }).width
      setWidth(next)
    }
    const onEnd = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      document.body.removeAttribute('data-workspace-dragging')
      dispatchPreviewUpdate()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd, { once: true })
    window.addEventListener('pointercancel', onEnd, { once: true })
  }

  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setWidth((current) => clampProjectRightSidebarWidth({ value: current + 24 }).width)
      dispatchPreviewUpdate()
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      setWidth((current) => clampProjectRightSidebarWidth({ value: current - 24 }).width)
      dispatchPreviewUpdate()
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setWidth(MIN_RIGHT_SIDEBAR_WIDTH)
      dispatchPreviewUpdate()
    }
    if (event.key === 'End') {
      event.preventDefault()
      setWidth(maxProjectRightSidebarWidth().width)
      dispatchPreviewUpdate()
    }
  }

  return {
    width,
    maxWidth: maxProjectRightSidebarWidth().width,
    startResize,
    resizeWithKeyboard,
  }
}
