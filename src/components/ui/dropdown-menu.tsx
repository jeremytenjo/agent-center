import * as React from 'react'
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui'
import { CheckIcon, ChevronRightIcon } from 'lucide-react'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { useSurfaceMotion, useSurfaceOpen } from './motionSurface'

const MenuOpenContext = React.createContext(false)
const SubMenuOpenContext = React.createContext(false)
const MotionMenuContent = motion.create(DropdownMenuPrimitive.Content)
const MotionSubMenuContent = motion.create(DropdownMenuPrimitive.SubContent)

function DropdownMenu({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  const state = useSurfaceOpen(props)
  return (
    <MenuOpenContext.Provider value={state.open}>
      <DropdownMenuPrimitive.Root data-slot='dropdown-menu' {...props} {...state} />
    </MenuOpenContext.Provider>
  )
}

function DropdownMenuTrigger({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot='dropdown-menu-trigger' {...props} />
}

function DropdownMenuContent({
  className,
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof MotionMenuContent>) {
  const open = React.useContext(MenuOpenContext)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const setContentRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      contentRef.current = node
      if (typeof props.ref === 'function') return props.ref(node)
      if (props.ref) props.ref.current = node
    },
    [props.ref],
  )
  const { animation } = useSurfaceMotion()
  return (
    <AnimatePresence>
      {open || props.forceMount ? (
        <DropdownMenuPrimitive.Portal forceMount>
          <MotionMenuContent
            data-slot='dropdown-menu-content'
            sideOffset={sideOffset}
            className={cn(
              'z-50 origin-(--radix-dropdown-menu-content-transform-origin) min-w-[10rem] overflow-hidden rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl',
              className,
            )}
            {...props}
            {...animation}
            ref={setContentRef}
            onInteractOutside={(event) => {
              props.onInteractOutside?.(event)
              // The trigger already toggles the menu. During an exit it can
              // reopen the same layer, which must not also dismiss itself.
              const content = contentRef.current
              const trigger = content?.ownerDocument.getElementById(
                content.getAttribute('aria-labelledby') ?? '',
              )
              if (event.target instanceof Node && trigger?.contains(event.target)) {
                event.preventDefault()
              }
            }}
          />
        </DropdownMenuPrimitive.Portal>
      ) : null}
    </AnimatePresence>
  )
}

function DropdownMenuItem({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  variant?: 'default' | 'destructive'
}) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot='dropdown-menu-item'
      data-variant={variant}
      className={cn(
        'relative flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-muted focus:text-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10',
        className,
      )}
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot='dropdown-menu-checkbox-item'
      className={cn(
        'relative flex cursor-default items-center gap-2 rounded-lg py-1.5 pr-2 pl-8 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-muted focus:text-foreground',
        className,
      )}
      {...props}
    >
      <span className='pointer-events-none absolute left-2 flex size-4 items-center justify-center'>
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon className='size-4' />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  return (
    <DropdownMenuPrimitive.RadioGroup data-slot='dropdown-menu-radio-group' {...props} />
  )
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot='dropdown-menu-radio-item'
      className={cn(
        'relative flex cursor-default items-center gap-2 rounded-lg py-1.5 pr-2 pl-8 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-muted focus:text-foreground',
        className,
      )}
      {...props}
    >
      <span className='pointer-events-none absolute left-2 flex size-4 items-center justify-center'>
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon className='size-4' />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.RadioItem>
  )
}

function DropdownMenuLabel({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot='dropdown-menu-label'
      className={cn('px-2 py-1.5 text-xs font-medium text-muted-foreground', className)}
      {...props}
    />
  )
}

function DropdownMenuSub({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  const state = useSurfaceOpen(props)
  return (
    <SubMenuOpenContext.Provider value={state.open}>
      <DropdownMenuPrimitive.Sub {...props} {...state} />
    </SubMenuOpenContext.Provider>
  )
}

function DropdownMenuSubTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger>) {
  return (
    <DropdownMenuPrimitive.SubTrigger
      className={cn(
        'flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-none select-none focus:bg-muted data-[state=open]:bg-muted',
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className='ml-auto size-4 shrink-0' />
    </DropdownMenuPrimitive.SubTrigger>
  )
}

function DropdownMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof MotionSubMenuContent>) {
  const open = React.useContext(SubMenuOpenContext)
  const { animation } = useSurfaceMotion()
  return (
    <AnimatePresence>
      {open || props.forceMount ? (
        <DropdownMenuPrimitive.Portal forceMount>
          <MotionSubMenuContent
            className={cn(
              'z-50 origin-(--radix-dropdown-menu-content-transform-origin) min-w-[10rem] overflow-hidden rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl',
              className,
            )}
            {...props}
            {...animation}
          />
        </DropdownMenuPrimitive.Portal>
      ) : null}
    </AnimatePresence>
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot='dropdown-menu-separator'
      className={cn('-mx-1 my-1 h-px bg-border', className)}
      {...props}
    />
  )
}

function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot='dropdown-menu-shortcut'
      className={cn('ml-auto text-xs tracking-widest text-muted-foreground', className)}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
}
