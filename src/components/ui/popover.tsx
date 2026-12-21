import { createContext, useContext, type ComponentProps } from 'react'
import { Popover as Primitive } from 'radix-ui'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from 'cn'
import { useSurfaceMotion, useSurfaceOpen } from './motionSurface'

const OpenContext = createContext(false)
const MotionContent = motion.create(Primitive.Content)

export function Root(props: ComponentProps<typeof Primitive.Root>) {
  const state = useSurfaceOpen(props)
  return (
    <OpenContext.Provider value={state.open}>
      <Primitive.Root {...props} {...state} />
    </OpenContext.Provider>
  )
}

export function Portal(props: ComponentProps<typeof Primitive.Portal>) {
  const open = useContext(OpenContext)
  return (
    <AnimatePresence>
      {open || props.forceMount ? <Primitive.Portal {...props} forceMount /> : null}
    </AnimatePresence>
  )
}

export function Content({ className, ...props }: ComponentProps<typeof MotionContent>) {
  const { animation } = useSurfaceMotion()
  return (
    <MotionContent
      className={cn('origin-(--radix-popover-content-transform-origin)', className)}
      {...props}
      {...animation}
    />
  )
}

export const Trigger = Primitive.Trigger
export const Anchor = Primitive.Anchor
export const Close = Primitive.Close
