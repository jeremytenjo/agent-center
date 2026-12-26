import { ArrowDownIcon } from 'lucide-react'

import { cn } from 'cn'

/**
 * Round floating button that returns a scrolled-up conversation to its latest
 * message. Place it inside a `relative` wrapper around the scroll container.
 * `progress` (0 to 1) fills its border as a ring showing how close the reader
 * is to the bottom.
 */
export function ScrollToBottomButton(props: {
  visible: boolean
  onClick: () => void
  progress?: number
  className?: string
}) {
  if (!props.visible) return null
  return (
    <button
      type='button'
      aria-label='Scroll to latest message'
      title='Scroll to latest message'
      onClick={props.onClick}
      className={cn(
        'absolute bottom-3 left-1/2 z-10 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background/90 text-foreground shadow-sm backdrop-blur transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        props.className,
      )}
    >
      {props.progress === undefined ? null : (
        <ScrollProgressRing progress={props.progress} />
      )}
      <ArrowDownIcon aria-hidden='true' className='size-4' />
    </button>
  )
}

/** A ring drawn over the button's border, filled clockwise from the top. */
function ScrollProgressRing(props: { progress: number }) {
  const filled = Math.min(1, Math.max(0, props.progress)) * 100
  return (
    <svg
      aria-hidden='true'
      data-testid='scroll-progress-ring'
      data-progress={Math.round(filled)}
      viewBox='0 0 36 36'
      className='pointer-events-none absolute -inset-px size-[calc(100%+2px)] -rotate-90'
    >
      <circle
        cx='18'
        cy='18'
        r='17'
        fill='none'
        pathLength={100}
        strokeWidth={2}
        strokeLinecap='round'
        strokeDasharray='100'
        strokeDashoffset={100 - filled}
        className='stroke-primary motion-safe:transition-[stroke-dashoffset] motion-safe:duration-150'
      />
    </svg>
  )
}
