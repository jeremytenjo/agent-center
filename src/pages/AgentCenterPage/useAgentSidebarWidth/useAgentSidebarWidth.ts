import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import { setAgentRailOpen } from '../../../hooks/useAgentRailOpen/useAgentRailOpen'
import { agentSidebarWidthKey, clampAgentSidebarWidth } from '../utils/agentCenterFormat'

/** Dragging the rail narrower than this hides it instead of resizing it. */
export const agentSidebarCollapseWidth = 200

/**
 * The agents rail's width: restored from local storage, kept within the
 * window, published as `--agent-sidebar-width`, and resized by dragging the
 * edge or with the arrow, Home and End keys. Dragging it well past its minimum
 * width hides the rail and keeps the width it had before the drag.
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
    const onMove = (move: PointerEvent): void => {
      const requested = startWidth + (move.clientX - startX) * direction
      if (requested < agentSidebarCollapseWidth) {
        onUp()
        setSidebarWidth(startWidth)
        setAgentRailOpen(false)
        return
      }
      setSidebarWidth(clampAgentSidebarWidth(requested))
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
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
