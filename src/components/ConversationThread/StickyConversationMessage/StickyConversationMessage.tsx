import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { cn } from '../../../lib/utils'

/** Keep a prompt at the top until the end of its conversation turn. */
export function StickyConversationMessage(props: {
  compact: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(false)

  useLayoutEffect(() => {
    const message = ref.current
    const thread = message?.parentElement?.parentElement
    if (!message || !thread) return

    // Long prompts and attachment-heavy messages must leave room to read the reply.
    const measure = () => setFits(message.offsetHeight <= thread.clientHeight / 2)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(message)
    observer.observe(thread)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      className={cn(
        'min-w-0 shrink-0 empty:hidden',
        fits &&
          cn(
            "sticky top-0 z-10 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-3 after:bg-linear-to-b after:to-transparent after:content-['']",
            props.compact
              ? 'bg-background after:from-background'
              : 'bg-card after:from-card',
          ),
      )}
    >
      {props.children}
    </div>
  )
}
