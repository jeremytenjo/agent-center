import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import { agentSidebarWidthKey, clampAgentSidebarWidth } from '../utils/agentCenterFormat'

/**
 * The agents rail's width: restored from local storage, kept within the
 * window, published as `--agent-sidebar-width`, and resized by dragging the
 * edge or with the arrow, Home and End keys.
 */
export function useAgentSidebarWidth(props: { side?: 'left' | 'right' }): {
  sidebarWidth: number
  startSidebarResize: (event: ReactPointerEvent<HTMLDivElement>) => void
  resizeSidebarWithKeyboard: (event: ReactKeyboardEvent<HTMLDivElement>) => void
} {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    if (typeof window === 'undefined') return 384
    try {
      const stored = Number(window.localStorage.getItem(agentSidebarWidthKey))
      return clampAgentSidebarWidth(
        Number.isFinite(stored) && stored > 0
          ? stored
          : Math.min(384, window.innerWidth * 0.4),
      )
    } catch {
      return 384
    }
  })

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--agent-sidebar-width',
      `${sidebarWidth}px`,
    )
    try {
      window.localStorage.setItem(agentSidebarWidthKey, String(sidebarWidth))
    } catch {
      /* optional */
    }
  }, [sidebarWidth])
  useEffect(() => {
    const onResize = (): void =>
      setSidebarWidth((current) => clampAgentSidebarWidth(current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = sidebarWidth
    const direction = props.side === 'right' ? -1 : 1
    const onMove = (move: PointerEvent): void =>
      setSidebarWidth(
        clampAgentSidebarWidth(startWidth + (move.clientX - startX) * direction),
      )
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp, { once: true })
  }
  const resizeSidebarWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const direction = props.side === 'right' ? -1 : 1
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setSidebarWidth((current) => clampAgentSidebarWidth(current - 16 * direction))
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      setSidebarWidth((current) => clampAgentSidebarWidth(current + 16 * direction))
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setSidebarWidth(clampAgentSidebarWidth(300))
    }
    if (event.key === 'End') {
      event.preventDefault()
      setSidebarWidth(clampAgentSidebarWidth(640))
    }
  }

  return { sidebarWidth, startSidebarResize, resizeSidebarWithKeyboard }
}
