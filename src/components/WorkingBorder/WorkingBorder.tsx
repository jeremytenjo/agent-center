import type { ReactNode } from 'react'

import { cn } from '../../lib/utils'

/**
 * The running border: a faint outline with a white arc circling it. The arc
 * is a spinning square clipped to the edge; reduced motion keeps the still
 * outline. Place it in a `relative` parent. With `children` the inside is
 * covered by them (a 1px inset fill, as conversation rows do); without, the
 * inside is masked out so the parent's own background shows through.
 */
export function WorkingBorder(props: { className?: string; children?: ReactNode }) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'pointer-events-none absolute -inset-px overflow-hidden rounded-[inherit] bg-foreground/15',
        !props.children &&
          'p-px [mask:linear-gradient(#000_0_0)_content-box_exclude,linear-gradient(#000_0_0)]',
        props.className,
      )}
    >
      <span className='absolute top-1/2 left-1/2 aspect-square w-[200%] -translate-x-1/2 -translate-y-1/2 animate-[spin_3s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0%,transparent_70%,var(--color-foreground)_100%)] motion-reduce:hidden' />
      {props.children}
    </span>
  )
}
