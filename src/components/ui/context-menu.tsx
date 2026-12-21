import * as React from 'react'
import { ContextMenu as ContextMenuPrimitive } from 'radix-ui'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { useSurfaceMotion, useSurfaceOpen } from './motionSurface'

const ContextMenuOpenContext = React.createContext(false)
const MotionContextMenuContent = motion.create(ContextMenuPrimitive.Content)

function ContextMenu(props: React.ComponentProps<typeof ContextMenuPrimitive.Root>) {
  const state = useSurfaceOpen(props)
  return (
    <ContextMenuOpenContext.Provider value={state.open}>
      <ContextMenuPrimitive.Root data-slot='context-menu' {...props} {...state} />
    </ContextMenuOpenContext.Provider>
  )
}

function ContextMenuTrigger(
  props: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>,
) {
  return <ContextMenuPrimitive.Trigger data-slot='context-menu-trigger' {...props} />
}

function ContextMenuContent({
  className,
  collisionPadding = 8,
  ...props
}: React.ComponentProps<typeof MotionContextMenuContent>) {
  const open = React.useContext(ContextMenuOpenContext)
  const { animation } = useSurfaceMotion()
  return (
    <AnimatePresence>
      {open || props.forceMount ? (
        <ContextMenuPrimitive.Portal forceMount>
          <MotionContextMenuContent
            data-slot='context-menu-content'
            collisionPadding={collisionPadding}
            className={cn(
              'z-50 origin-(--radix-context-menu-content-transform-origin) min-w-44 overflow-hidden rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl',
              className,
            )}
            {...props}
            {...animation}
          />
        </ContextMenuPrimitive.Portal>
      ) : null}
    </AnimatePresence>
  )
}

function ContextMenuItem({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & {
  variant?: 'default' | 'destructive'
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot='context-menu-item'
      data-variant={variant}
      className={cn(
        'relative flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-muted focus:text-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive',
        className,
      )}
      {...props}
    />
  )
}

function ContextMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot='context-menu-separator'
      className={cn('-mx-1 my-1 h-px bg-border', className)}
      {...props}
    />
  )
}

export {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
}
