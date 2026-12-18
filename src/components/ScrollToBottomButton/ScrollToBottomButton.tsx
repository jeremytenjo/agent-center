import { ArrowDownIcon } from 'lucide-react'

import { cn } from '../../lib/utils'

/**
 * Round floating button that returns a scrolled-up conversation to its latest
 * message. Place it inside a `relative` wrapper around the scroll container.
 */
export function ScrollToBottomButton(props: {
  visible: boolean
  onClick: () => void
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
      <ArrowDownIcon aria-hidden='true' className='size-4' />
    </button>
  )
}
