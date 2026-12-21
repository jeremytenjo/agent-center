'use client'

import * as React from 'react'
import { cn } from 'cn'
import { Progress as ProgressPrimitive } from 'radix-ui'
import { motion, useReducedMotion } from 'motion/react'

function Progress({
  className,
  value,
  max = 100,
  indicatorClassName,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & {
  indicatorClassName?: string
}) {
  const reducedMotion = useReducedMotion()
  const percent = Math.min(100, Math.max(0, ((value ?? 0) / max) * 100))
  return (
    <ProgressPrimitive.Root
      data-slot='progress'
      className={cn(
        'relative flex h-1 w-full items-center overflow-hidden rounded-full bg-muted',
        className,
      )}
      value={value}
      max={max}
      {...props}
    >
      <ProgressPrimitive.Indicator asChild>
        <motion.div
          data-slot='progress-indicator'
          className={cn('size-full flex-1 bg-primary', indicatorClassName)}
          initial={false}
          animate={{ x: `${percent - 100}%` }}
          transition={{ duration: reducedMotion ? 0 : 0.3, ease: 'easeOut' }}
        />
      </ProgressPrimitive.Indicator>
    </ProgressPrimitive.Root>
  )
}

export { Progress }
