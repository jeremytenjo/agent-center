import { useEffect, useRef } from 'react'
import type { MouseEvent, PointerEvent } from 'react'

/** How long a finger rests on a row before its actions open. */
const LONG_PRESS_MS = 500
/** Movement beyond this many pixels is a scroll or a swipe, not a press. */
const MOVE_TOLERANCE = 8

/**
 * Long-press handlers for the rows of a list; `bind(key)` gives one row its
 * handlers. A press that rests in place calls `onLongPress(key)` and swallows
 * the click that would follow; moving (a scroll or a swipe) cancels it.
 * Right-click and Android's long-press `contextmenu` open it too, and the
 * browser's own link menu is suppressed. One press runs at a time.
 */
export function useLongPress(props: { onLongPress: (key: string) => void }) {
  const timer = useRef<number | null>(null)
  const origin = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const onLongPress = useRef(props.onLongPress)
  onLongPress.current = props.onLongPress

  const cancel = (): void => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    origin.current = null
  }
  const fire = (key: string): void => {
    cancel()
    fired.current = true
    navigator.vibrate?.(10)
    onLongPress.current(key)
  }
  useEffect(() => cancel, [])

  const bind = (key: string) => ({
    onPointerDown: (event: PointerEvent): void => {
      fired.current = false
      cancel()
      if (event.pointerType === 'mouse' && event.button !== 0) return
      origin.current = { x: event.clientX, y: event.clientY }
      timer.current = window.setTimeout(() => fire(key), LONG_PRESS_MS)
    },
    onPointerMove: (event: PointerEvent): void => {
      if (!origin.current) return
      const moved = Math.hypot(
        event.clientX - origin.current.x,
        event.clientY - origin.current.y,
      )
      if (moved > MOVE_TOLERANCE) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (event: MouseEvent): void => {
      event.preventDefault()
      if (!fired.current) fire(key)
    },
    onClick: (event: MouseEvent): void => {
      if (!fired.current) return
      // The press opened the actions; it is not also a tap on the row.
      event.preventDefault()
      event.stopPropagation()
      fired.current = false
    },
  })
  return { bind }
}
