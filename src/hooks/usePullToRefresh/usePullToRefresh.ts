import { useEffect, useRef, useState } from 'react'

/** Movement before the gesture picks a direction, so taps and swipes pass through. */
const LOCK_DISTANCE_PX = 8
/** Finger travel counts for half: the list resists being pulled. */
const RESISTANCE = 0.5
/** Pull distance that refreshes on release. */
export const PULL_TRIGGER_PX = 64
const MAX_PULL_PX = 112
/** Where the indicator rests while the refresh runs. */
const REFRESHING_PX = 48

export type PullToRefreshState = {
  /** How far the list is pulled down, in pixels. */
  pull: number
  /** The finger is held while the list is pulled far enough to refresh. */
  dragging: boolean
  armed: boolean
  refreshing: boolean
}

/**
 * Touch pull-to-refresh for any scroll container: pulling down while the list
 * is scrolled to the top, past `PULL_TRIGGER_PX`, runs `onRefresh` on release
 * and holds the indicator until it settles. Horizontal swipes (row actions)
 * and ordinary scrolls pass through untouched.
 */
export function usePullToRefresh(props: {
  /** The scroll container, from a callback ref so a late mount still attaches. */
  element: HTMLElement | null
  onRefresh: () => unknown
  enabled: boolean
}): PullToRefreshState {
  const [pull, setPull] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const onRefresh = useRef(props.onRefresh)
  onRefresh.current = props.onRefresh
  const refreshingRef = useRef(false)

  useEffect(() => {
    const { element } = props
    if (!element || !props.enabled) return
    let gesture: {
      startX: number
      startY: number
      direction: 'pending' | 'pull' | 'ignore'
      pull: number
    } | null = null

    const onTouchStart = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (!touch || event.touches.length > 1 || refreshingRef.current) return
      if (element.scrollTop > 0) return
      gesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        direction: 'pending',
        pull: 0,
      }
    }

    const onTouchMove = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (!gesture || !touch || gesture.direction === 'ignore') return
      const dx = touch.clientX - gesture.startX
      const dy = touch.clientY - gesture.startY
      if (gesture.direction === 'pending') {
        if (Math.hypot(dx, dy) < LOCK_DISTANCE_PX) return
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || element.scrollTop > 0) {
          gesture.direction = 'ignore'
          return
        }
        gesture.direction = 'pull'
        setDragging(true)
      }
      // Keep the browser from scrolling or rubber-banding while the list is pulled.
      if (dy > 0 && event.cancelable) event.preventDefault()
      gesture.pull = Math.min(MAX_PULL_PX, Math.max(0, dy * RESISTANCE))
      setPull(gesture.pull)
    }

    const onTouchEnd = (): void => {
      const ended = gesture
      gesture = null
      if (!ended || ended.direction !== 'pull') return
      setDragging(false)
      if (ended.pull < PULL_TRIGGER_PX) {
        setPull(0)
        return
      }
      refreshingRef.current = true
      setRefreshing(true)
      setPull(REFRESHING_PX)
      const settle = (): void => {
        refreshingRef.current = false
        setRefreshing(false)
        setPull(0)
      }
      let result: unknown
      try {
        result = onRefresh.current()
      } catch {
        settle()
        return
      }
      void Promise.resolve(result)
        .catch(() => undefined)
        .finally(settle)
    }

    element.addEventListener('touchstart', onTouchStart, { passive: true })
    element.addEventListener('touchmove', onTouchMove, { passive: false })
    element.addEventListener('touchend', onTouchEnd)
    element.addEventListener('touchcancel', onTouchEnd)
    return () => {
      element.removeEventListener('touchstart', onTouchStart)
      element.removeEventListener('touchmove', onTouchMove)
      element.removeEventListener('touchend', onTouchEnd)
      element.removeEventListener('touchcancel', onTouchEnd)
      setDragging(false)
      if (!refreshingRef.current) setPull(0)
    }
  }, [props.element, props.enabled])

  return { pull, dragging, armed: pull >= PULL_TRIGGER_PX, refreshing }
}
