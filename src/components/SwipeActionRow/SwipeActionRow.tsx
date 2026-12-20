import { useRef, useState, type ReactNode, type TouchEvent } from 'react'

import { cn } from '../../lib/utils'

const LOCK_DISTANCE_PX = 10
const TRIGGER_OFFSET_PX = 76
const MAX_OFFSET_PX = 116

/**
 * Touch left-swipe action wrapper shared by mobile lists (email threads and
 * agent conversations). Vertical scrolls pass through untouched once locked.
 */
export function SwipeActionRow(props: {
  enabled: boolean
  label: string
  icon: ReactNode
  onSwipe: () => void
  children: ReactNode
}) {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const gesture = useRef<{
    startX: number
    startY: number
    direction: 'pending' | 'horizontal' | 'vertical'
    suppressClick: boolean
  }>({ startX: 0, startY: 0, direction: 'pending', suppressClick: false })

  if (!props.enabled) return <>{props.children}</>

  const armed = offset <= -TRIGGER_OFFSET_PX
  const progress = Math.min(1, -offset / TRIGGER_OFFSET_PX)

  const onTouchStart = (event: TouchEvent<HTMLDivElement>): void => {
    const touch = event.touches[0]
    if (!touch) return
    gesture.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      direction: 'pending',
      suppressClick: false,
    }
    setDragging(true)
  }

  const onTouchMove = (event: TouchEvent<HTMLDivElement>): void => {
    const touch = event.touches[0]
    if (!touch) return
    const current = gesture.current
    if (current.direction === 'vertical') return
    const dx = touch.clientX - current.startX
    const dy = touch.clientY - current.startY
    if (current.direction === 'pending') {
      if (Math.hypot(dx, dy) < LOCK_DISTANCE_PX) return
      if (Math.abs(dy) >= Math.abs(dx) || dx >= 0) {
        current.direction = 'vertical'
        setDragging(false)
        setOffset(0)
        return
      }
      current.direction = 'horizontal'
      current.suppressClick = true
    }
    const clamped = Math.max(-MAX_OFFSET_PX, Math.min(0, dx))
    setOffset(clamped)
  }

  const finish = (trigger: boolean): void => {
    setDragging(false)
    const shouldFire = trigger && gesture.current.direction === 'horizontal' && armed
    setOffset(0)
    if (shouldFire) props.onSwipe()
  }

  return (
    <div className='relative overflow-hidden rounded-xl'>
      <div
        aria-hidden='true'
        className='pointer-events-none absolute inset-0 flex items-center justify-end gap-1.5 rounded-xl bg-muted px-4 text-xs font-medium text-muted-foreground'
      >
        {props.icon}
        <span>{props.label}</span>
      </div>
      {/* The action color fills in with the drag and is complete once a release would fire. */}
      <div
        aria-hidden='true'
        data-swipe-progress={progress.toFixed(2)}
        style={{ opacity: progress }}
        className={cn(
          'pointer-events-none absolute inset-0 flex items-center justify-end gap-1.5 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground',
          !dragging &&
            'transition-opacity duration-200 ease-out motion-reduce:transition-none',
        )}
      >
        <span
          style={{ transform: `scale(${0.85 + 0.15 * progress})` }}
          className={cn(
            'flex items-center gap-1.5',
            armed && 'font-semibold',
            !dragging &&
              'transition-transform duration-200 ease-out motion-reduce:transition-none',
          )}
        >
          {props.icon}
          <span>{props.label}</span>
        </span>
      </div>
      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={() => finish(true)}
        onTouchCancel={() => finish(false)}
        onClickCapture={(event) => {
          if (!gesture.current.suppressClick) return
          gesture.current.suppressClick = false
          event.preventDefault()
          event.stopPropagation()
        }}
        style={{
          transform: offset === 0 ? undefined : `translate3d(${offset}px, 0, 0)`,
        }}
        className={cn(
          'relative touch-pan-y rounded-xl bg-background',
          !dragging && 'transition-transform duration-200 ease-out',
        )}
      >
        {props.children}
      </div>
    </div>
  )
}
