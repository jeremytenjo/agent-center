import { useEffect, useRef } from 'react'

/** How close to the list's visible edge a drag starts scrolling it, in px. */
const EDGE_PX = 96
const MAX_SCROLL_STEP_PX = 14

type Gesture = {
  anchor: string
  /** Selects the rows crossed when the anchor was unselected, else unselects them. */
  adding: boolean
  base: ReadonlySet<string>
  x: number
  y: number
  frame: number | null
}

const midpoint = (touches: TouchList): { x: number; y: number } | null => {
  const points = Array.from(touches)
  if (points.length === 0) return null
  return {
    x: points.reduce((sum, touch) => sum + touch.clientX, 0) / points.length,
    y: points.reduce((sum, touch) => sum + touch.clientY, 0) / points.length,
  }
}

/** The id of the row (`data-thread-id`) under a point inside the list. */
const rowAt = (element: HTMLElement, x: number, y: number): string | null => {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-thread-id]')
  return row && element.contains(row) ? (row.dataset.threadId ?? null) : null
}

/**
 * Two-finger drag to select, as in iOS Mail: putting two fingers on a row and
 * dragging selects every row between it and the row under the fingers (or
 * unselects them, when the first row was already selected). The list scrolls
 * while the fingers rest near its top or bottom edge. Rows mark themselves
 * with `data-thread-id`; one-finger scrolls, swipes and taps pass through.
 */
export function useTwoFingerSelect(props: {
  element: HTMLElement | null
  enabled: boolean
  selected: ReadonlySet<string> | null
  onChange: (ids: Set<string>) => void
}): void {
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    const { element } = props
    if (!element || !props.enabled) return
    let gesture: Gesture | null = null

    const select = (current: string): void => {
      if (!gesture) return
      const ids = Array.from(
        element.querySelectorAll<HTMLElement>('[data-thread-id]'),
        (row) => row.dataset.threadId ?? '',
      )
      const from = ids.indexOf(gesture.anchor)
      const to = ids.indexOf(current)
      if (from < 0 || to < 0) return
      const next = new Set(gesture.base)
      for (const id of ids.slice(Math.min(from, to), Math.max(from, to) + 1))
        if (gesture.adding) next.add(id)
        else next.delete(id)
      latest.current.onChange(next)
    }

    const autoScroll = (): void => {
      if (!gesture) return
      const rect = element.getBoundingClientRect()
      const top = Math.max(rect.top, 0) + EDGE_PX
      const bottom = Math.min(rect.bottom, window.innerHeight) - EDGE_PX
      const depth =
        gesture.y < top ? gesture.y - top : gesture.y > bottom ? gesture.y - bottom : 0
      if (depth !== 0) {
        const step = Math.max(-1, Math.min(1, depth / EDGE_PX)) * MAX_SCROLL_STEP_PX
        element.scrollTop += step
        const row = rowAt(element, gesture.x, gesture.y)
        if (row) select(row)
      }
      gesture.frame = requestAnimationFrame(autoScroll)
    }

    // Cancelling the touches also keeps the browser from sending a click.
    const swallow = (event: TouchEvent): void => {
      if (event.cancelable) event.preventDefault()
      // Rows' swipe and the pull to refresh see one finger; keep them out.
      event.stopPropagation()
    }

    const onTouchStart = (event: TouchEvent): void => {
      if (gesture || event.touches.length !== 2) return
      const point = midpoint(event.touches)
      const anchor = point && rowAt(element, point.x, point.y)
      if (!point || !anchor) return
      swallow(event)
      const base = new Set(latest.current.selected ?? [])
      gesture = { anchor, adding: !base.has(anchor), base, ...point, frame: null }
      select(anchor)
      gesture.frame = requestAnimationFrame(autoScroll)
    }

    const onTouchMove = (event: TouchEvent): void => {
      if (!gesture) return
      swallow(event)
      const point = midpoint(event.touches)
      if (!point) return
      gesture.x = point.x
      gesture.y = point.y
      const row = rowAt(element, point.x, point.y)
      if (row) select(row)
    }

    const onTouchEnd = (event: TouchEvent): void => {
      if (!gesture) return
      swallow(event)
      if (event.touches.length > 0) return
      if (gesture.frame !== null) cancelAnimationFrame(gesture.frame)
      gesture = null
    }

    const capture = { capture: true, passive: false }
    element.addEventListener('touchstart', onTouchStart, capture)
    element.addEventListener('touchmove', onTouchMove, capture)
    element.addEventListener('touchend', onTouchEnd, capture)
    element.addEventListener('touchcancel', onTouchEnd, capture)
    return () => {
      if (gesture?.frame != null) cancelAnimationFrame(gesture.frame)
      element.removeEventListener('touchstart', onTouchStart, capture)
      element.removeEventListener('touchmove', onTouchMove, capture)
      element.removeEventListener('touchend', onTouchEnd, capture)
      element.removeEventListener('touchcancel', onTouchEnd, capture)
    }
  }, [props.element, props.enabled])
}
