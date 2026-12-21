import { useState } from 'react'
import { useReducedMotion, type MotionProps } from 'motion/react'

/** Synchronize an externally controlled or uncontrolled Radix open state with Motion. */
export function useSurfaceOpen(props: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [localOpen, setLocalOpen] = useState(props.defaultOpen ?? false)
  return {
    open: props.open ?? localOpen,
    onOpenChange(open: boolean) {
      if (props.open === undefined) setLocalOpen(open)
      props.onOpenChange?.(open)
    },
  }
}

/** Shared short surface transitions. CSS positioning stays with the Radix primitives. */
export function useSurfaceMotion(props: { fadeOnly?: boolean } = {}): {
  animation: Pick<MotionProps, 'initial' | 'animate' | 'exit' | 'transition'>
  reducedMotion: boolean
} {
  const reducedMotion = useReducedMotion() === true
  const hidden = props.fadeOnly
    ? { opacity: 0 }
    : { opacity: 0, scale: reducedMotion ? 1 : 0.95 }
  const visible = props.fadeOnly ? { opacity: 1 } : { opacity: 1, scale: 1 }
  return {
    reducedMotion,
    animation: {
      initial: hidden,
      animate: visible,
      exit: hidden,
      transition: { duration: reducedMotion ? 0 : 0.1, ease: 'easeInOut' },
    },
  }
}
