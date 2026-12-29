import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'

import { cn } from 'cn'
import { motion, useReducedMotion } from 'motion/react'

const LOCK_DISTANCE_PX = 10
const TRIGGER_OFFSET_PX = 76
const MAX_OFFSET_PX = 116
const EXIT_OVERSHOOT_PX = 16
const SLIDE_EXIT_S = 0.18
const COLLAPSE_EXIT_S = 0.16

type ExitPhase = 'idle' | 'sliding' | 'collapsing' | 'exited'

/** Manages left-swipe drag tracking, exit animation phases, and recovery. */
function useSwipeRowGesture(props: {
  enabled: boolean
  paused: boolean
  exitOnSwipe: boolean
  reducedMotion: boolean
  onSwipe: () => void
}) {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [phase, setPhase] = useState<ExitPhase>('idle')
  const width = useRef(1)
  const fired = useRef(false)
  const wasDisabledWhileExiting = useRef(false)
  const gesture = useRef<{
    startX: number
    startY: number
    direction: 'pending' | 'horizontal' | 'vertical'
    suppressClick: boolean
  }>({ startX: 0, startY: 0, direction: 'pending', suppressClick: false })

  useEffect(() => {
    if (phase === 'idle') return
    if (!props.enabled) {
      wasDisabledWhileExiting.current = true
      return
    }
    if (phase === 'exited' && wasDisabledWhileExiting.current) {
      wasDisabledWhileExiting.current = false
      fired.current = false
      setPhase('idle')
      setOffset(0)
    }
  }, [phase, props.enabled])

  const leaving = phase !== 'idle'
  const armed = leaving || offset <= -TRIGGER_OFFSET_PX

  const onTouchStart = (event: TouchEvent<HTMLDivElement>): void => {
    if (leaving) return
    if (props.paused) {
      gesture.current = {
        ...gesture.current,
        direction: 'vertical',
        suppressClick: false,
      }
      return
    }
    const touch = event.touches[0]
    if (!touch) return
    width.current = Math.max(event.currentTarget.getBoundingClientRect().width, 1)
    gesture.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      direction: 'pending',
      suppressClick: false,
    }
    setDragging(true)
  }

  const onTouchMove = (event: TouchEvent<HTMLDivElement>): void => {
    if (leaving) return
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
    setOffset(Math.max(-MAX_OFFSET_PX, Math.min(0, dx)))
  }

  const finish = (trigger: boolean): void => {
    if (leaving) return
    setDragging(false)
    const shouldFire = trigger && gesture.current.direction === 'horizontal' && armed
    if (!shouldFire) {
      setOffset(0)
      return
    }
    if (!props.exitOnSwipe || props.reducedMotion) {
      setOffset(0)
      props.onSwipe()
      return
    }
    fired.current = false
    wasDisabledWhileExiting.current = false
    setPhase('sliding')
    setOffset(Math.min(offset - EXIT_OVERSHOOT_PX, -(width.current + EXIT_OVERSHOOT_PX)))
  }

  const onSlideComplete = (): void => {
    if (phase === 'sliding') setPhase('collapsing')
  }

  const onCollapseComplete = (): void => {
    if (phase !== 'collapsing' || fired.current) return
    fired.current = true
    setPhase('exited')
    props.onSwipe()
  }

  const consumeSuppressedClick = (): boolean => {
    if (!gesture.current.suppressClick) return false
    gesture.current.suppressClick = false
    return true
  }

  return {
    offset,
    dragging,
    phase,
    leaving,
    armed,
    onTouchStart,
    onTouchMove,
    finish,
    onSlideComplete,
    onCollapseComplete,
    consumeSuppressedClick,
  }
}

/**
 * Touch left-swipe action wrapper shared by mobile lists (email threads,
 * agent conversations, and notifications). Vertical scrolls pass through
 * untouched once locked; releasing past the threshold slides the row out and
 * collapses its slot before firing `onSwipe`.
 */
export function SwipeActionRow(props: {
  enabled: boolean
  label: string
  icon: ReactNode
  onSwipe: () => void
  /** Set false when the action keeps the row in place (e.g. a confirm dialog). */
  exitOnSwipe?: boolean
  /** Ignores swipes but keeps the row mounted, unlike `enabled={false}`. */
  paused?: boolean
  children: ReactNode
}) {
  const reducedMotion = useReducedMotion() === true
  const swipe = useSwipeRowGesture({
    enabled: props.enabled,
    paused: props.paused === true,
    exitOnSwipe: props.exitOnSwipe !== false,
    reducedMotion,
    onSwipe: props.onSwipe,
  })

  if (!props.enabled && swipe.phase === 'idle') return <>{props.children}</>

  const collapsed = swipe.phase === 'collapsing' || swipe.phase === 'exited'
  const progress = swipe.leaving ? 1 : Math.min(1, -swipe.offset / TRIGGER_OFFSET_PX)
  const slideTransition = {
    duration:
      swipe.dragging || reducedMotion
        ? 0
        : swipe.phase === 'sliding'
          ? SLIDE_EXIT_S
          : 0.2,
    ease: 'easeOut' as const,
  }
  const collapseTransition = {
    duration: reducedMotion ? 0 : COLLAPSE_EXIT_S,
    ease: 'easeOut' as const,
  }

  return (
    <motion.div
      data-swipe-state={swipe.phase}
      initial={false}
      animate={collapsed ? { height: 0, opacity: 0 } : { height: 'auto', opacity: 1 }}
      transition={collapseTransition}
      onAnimationComplete={swipe.onCollapseComplete}
      className={cn(
        'relative overflow-hidden rounded-xl',
        swipe.leaving && 'pointer-events-none',
      )}
    >
      <div
        aria-hidden='true'
        className='pointer-events-none absolute inset-0 flex items-center justify-end gap-1.5 rounded-xl bg-muted px-4 text-xs font-medium text-muted-foreground'
      >
        {props.icon}
        <span>{props.label}</span>
      </div>
      {/* The action color fills in with the drag and is complete once a release would fire. */}
      <motion.div
        aria-hidden='true'
        data-swipe-progress={progress.toFixed(2)}
        initial={false}
        animate={{ opacity: progress }}
        transition={slideTransition}
        className='pointer-events-none absolute inset-0 flex items-center justify-end gap-1.5 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground'
      >
        <motion.span
          initial={false}
          animate={{ scale: 0.85 + 0.15 * progress }}
          transition={slideTransition}
          className={cn('flex items-center gap-1.5', swipe.armed && 'font-semibold')}
        >
          {props.icon}
          <span>{props.label}</span>
        </motion.span>
      </motion.div>
      <motion.div
        onTouchStart={swipe.onTouchStart}
        onTouchMove={swipe.onTouchMove}
        onTouchEnd={() => swipe.finish(true)}
        onTouchCancel={() => swipe.finish(false)}
        onClickCapture={(event) => {
          if (!swipe.consumeSuppressedClick()) return
          event.preventDefault()
          event.stopPropagation()
        }}
        initial={false}
        animate={{ x: swipe.offset }}
        transition={slideTransition}
        onAnimationComplete={swipe.onSlideComplete}
        className='relative touch-pan-y rounded-xl bg-background'
      >
        {props.children}
      </motion.div>
    </motion.div>
  )
}
