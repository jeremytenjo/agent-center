import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import { LayoutGroup, MotionConfig, motion } from 'motion/react'
import { Slot, Tabs as TabsPrimitive } from 'radix-ui'

const TabsValueContext = React.createContext('')
// The variant whose selected tab shows a sliding indicator, or undefined when it does not animate.
const AnimatedTabsContext = React.createContext<'default' | 'pill' | undefined>(undefined)

function Tabs({
  className,
  defaultValue,
  value,
  onValueChange,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue ?? '')
  const selectedValue = value ?? uncontrolledValue

  return (
    <TabsValueContext value={selectedValue}>
      <TabsPrimitive.Root
        data-slot='tabs'
        orientation={orientation}
        defaultValue={defaultValue}
        value={value}
        onValueChange={(nextValue) => {
          if (value === undefined) setUncontrolledValue(nextValue)
          onValueChange?.(nextValue)
        }}
        className={cn('group/tabs flex gap-2 data-horizontal:flex-col', className)}
        {...props}
      />
    </TabsValueContext>
  )
}

const tabsListVariants = cva(
  'group/tabs-list inline-flex w-fit data-animated:isolate items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none',
  {
    variants: {
      variant: {
        default: 'bg-muted',
        line: 'gap-1 bg-transparent',
        pill: 'isolate group-data-horizontal/tabs:h-auto gap-0 rounded-xl border border-border/50 bg-card p-1.5',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function TabsList({
  className,
  variant = 'default',
  animated = variant === 'pill',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants> & {
    /** Slides an indicator to the selected tab. Pill lists always animate. */
    animated?: boolean
  }) {
  const layoutId = React.useId()
  const animatedVariant =
    animated && (variant === 'default' || variant === 'pill') ? variant : undefined
  const list = (
    <TabsPrimitive.List
      data-slot='tabs-list'
      data-variant={variant}
      data-animated={animatedVariant ? '' : undefined}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )

  return (
    <AnimatedTabsContext value={animatedVariant}>
      {animatedVariant ? (
        <MotionConfig reducedMotion='user'>
          <LayoutGroup id={layoutId}>
            <motion.div
              layoutScroll
              className='flex min-w-0 overflow-x-auto overflow-y-hidden'
            >
              {list}
            </motion.div>
          </LayoutGroup>
        </MotionConfig>
      ) : (
        list
      )}
    </AnimatedTabsContext>
  )
}

function TabsTrigger({
  asChild,
  children,
  className,
  value,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const animatedVariant = React.useContext(AnimatedTabsContext)
  const selectedValue = React.useContext(TabsValueContext)
  const showIndicator = animatedVariant !== undefined && selectedValue === value

  return (
    <TabsPrimitive.Trigger
      data-slot='tabs-trigger'
      asChild={asChild}
      value={value}
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-[background-color,color,border-color,box-shadow] group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        'group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent',
        'data-active:bg-background data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground',
        // Animated lists paint the selected background on the sliding indicator instead.
        'group-data-animated/tabs-list:data-active:border-transparent group-data-animated/tabs-list:data-active:bg-transparent group-data-animated/tabs-list:data-active:shadow-none dark:group-data-animated/tabs-list:data-active:border-transparent dark:group-data-animated/tabs-list:data-active:bg-transparent',
        'group-data-[variant=pill]/tabs-list:bg-transparent group-data-[variant=pill]/tabs-list:data-active:border-transparent group-data-[variant=pill]/tabs-list:data-active:bg-transparent dark:group-data-[variant=pill]/tabs-list:data-active:border-transparent dark:group-data-[variant=pill]/tabs-list:data-active:bg-transparent',
        'after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100',
        // Boxed focus ring for pill tabs; line tabs show focus as their underline. Default tabs
        // select on focus, so their selected background already marks the focused tab.
        'group-data-[variant=pill]/tabs-list:focus-visible:border-ring group-data-[variant=pill]/tabs-list:focus-visible:ring-[3px] group-data-[variant=pill]/tabs-list:focus-visible:ring-ring/50',
        'group-data-[variant=line]/tabs-list:focus-visible:text-foreground group-data-[variant=line]/tabs-list:focus-visible:after:opacity-100',
        className,
      )}
      {...props}
    >
      {showIndicator && (
        <motion.span
          data-slot='tabs-indicator'
          layoutId='selected-tab'
          className={cn(
            'pointer-events-none absolute -z-10 rounded-[inherit] shadow-sm',
            animatedVariant === 'pill'
              ? 'inset-0 bg-secondary'
              : '-inset-px border border-transparent bg-background dark:border-input dark:bg-input/30',
          )}
          initial={false}
          transition={{ duration: 0.18, ease: 'easeInOut' }}
          aria-hidden='true'
        />
      )}
      {asChild && animatedVariant ? (
        <Slot.Slottable>{children}</Slot.Slottable>
      ) : (
        children
      )}
    </TabsPrimitive.Trigger>
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot='tabs-content'
      className={cn('flex-1 text-sm outline-none', className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
