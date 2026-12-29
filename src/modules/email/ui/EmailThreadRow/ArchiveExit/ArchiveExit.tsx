import { useEffect, useRef, useState, type ReactNode } from 'react'

import { cn } from 'cn'

/** How long a row takes to slide out before the list drops it. */
export const ARCHIVE_EXIT_MS = 200

const reducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Plays a row's exit before an action removes it from the list. With reduced
 * motion the action runs at once; a repeated click while leaving is ignored.
 */
export function useRowExit() {
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const exitThen = (action: () => void): void => {
    if (timer.current) return
    if (reducedMotion()) return action()
    setLeaving(true)
    timer.current = setTimeout(() => {
      timer.current = null
      setLeaving(false)
      action()
    }, ARCHIVE_EXIT_MS)
  }
  return { leaving, exitThen }
}

/** Slides a row right, fades it and closes the gap it leaves. */
export function RowExit(props: { leaving: boolean; children: ReactNode }) {
  return (
    <div
      data-leaving={props.leaving || undefined}
      className={cn(
        'grid grid-cols-1 grid-rows-[1fr] transition-[grid-template-rows,opacity,translate] duration-200 ease-out motion-reduce:transition-none',
        props.leaving && 'pointer-events-none translate-x-6 grid-rows-[0fr] opacity-0',
      )}
    >
      <div className={cn('min-h-0 min-w-0', props.leaving && 'overflow-hidden')}>
        {props.children}
      </div>
    </div>
  )
}
