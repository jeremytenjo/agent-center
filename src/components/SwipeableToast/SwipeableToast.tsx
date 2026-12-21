import { useRef, useState, type PointerEvent, type ReactNode } from 'react'

import { cn } from '../../lib/utils'

const LOCK_DISTANCE_PX = 8
/** Share of the toast's width past which a release dismisses it. */
const DISMISS_SHARE = 0.35
/** A flick this fast (px per ms) dismisses however short it was. */
const FLICK_VELOCITY = 0.5
const EXIT_MS = 180

/**
 * The floating toast surface. It follows a horizontal swipe (touch or mouse),
 * fading as it goes, and slides out the way it was thrown once the release
 * passes a third of its width or is a quick flick; anything shorter springs
 * back. Vertical drags pass through to the page.
 */
export function SwipeableToast(props: {
  onDismiss: () => void
  className?: string
  onClick?: () => void
  children: ReactNode
}) {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const width = useRef(1)
  const gesture = useRef<{
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastTime: number
    velocity: number
    direction: 'pending' | 'horizontal' | 'vertical'
    suppressClick: boolean
  } | null>(null)

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (leaving || (event.pointerType === 'mouse' && event.button !== 0)) return
    width.current = Math.max(event.currentTarget.getBoundingClientRect().width, 1)
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      velocity: 0,
      direction: 'pending',
      suppressClick: false,
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return
    if (current.direction === 'vertical') return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (current.direction === 'pending') {
      if (Math.hypot(dx, dy) < LOCK_DISTANCE_PX) return
      if (Math.abs(dy) > Math.abs(dx)) {
        current.direction = 'vertical'
        return
      }
      current.direction = 'horizontal'
      current.suppressClick = true
      // Keep the drag when the pointer leaves the toast; a pointer the browser
      // no longer tracks cannot be captured, and the drag works without it.
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {}
      setDragging(true)
    }
    const elapsed = event.timeStamp - current.lastTime
    if (elapsed > 0) current.velocity = (event.clientX - current.lastX) / elapsed
    current.lastX = event.clientX
    current.lastTime = event.timeStamp
    setOffset(dx)
  }

  const finish = (event: PointerEvent<HTMLDivElement>, cancelled: boolean): void => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return
    if (current.direction !== 'horizontal') {
      gesture.current = null
      return
    }
    setDragging(false)
    const far = Math.abs(offset) > width.current * DISMISS_SHARE
    const flicked =
      Math.abs(current.velocity) > FLICK_VELOCITY &&
      Math.sign(current.velocity) === Math.sign(offset)
    if (cancelled || !(far || flicked)) {
      setOffset(0)
      return
    }
    const direction = offset < 0 ? -1 : 1
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      props.onDismiss()
      return
    }
    setLeaving(true)
    setOffset(direction * (width.current + 48))
    window.setTimeout(props.onDismiss, EXIT_MS)
  }

  const fade = Math.max(0, 1 - Math.abs(offset) / width.current)

  return (
    <div
      role='status'
      aria-live='polite'
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => finish(event, false)}
      onPointerCancel={(event) => finish(event, true)}
      onClickCapture={(event) => {
        if (!gesture.current?.suppressClick) return
        gesture.current = null
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={props.onClick}
      style={{
        transform: offset === 0 ? undefined : `translate3d(${offset}px, 0, 0)`,
        opacity: offset === 0 ? undefined : fade,
      }}
      className={cn(
        'pointer-events-auto max-w-[min(440px,calc(100vw-32px))] touch-pan-y rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg select-none',
        !dragging &&
          'transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none',
        props.className,
      )}
    >
      {props.children}
    </div>
  )
}
