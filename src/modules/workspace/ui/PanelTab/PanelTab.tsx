import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { TabsList, TabsTrigger } from '@agent-center/components/ui/tabs'

/**
 * Class for a Dockview whose tabs are panel tabs: put it on the DockviewReact
 * `className`. The selected tab is a bordered chip and the others stay clear.
 * The Dockview tab itself is `PanelTab` in `DockPanelTab`, so these Radix tab
 * helpers never load Dockview.
 */
export const panelTabsClassName = 'agent-center-panel-tabs'

/**
 * A row of panel tabs for Radix `Tabs` (outside a Dockview): use it with
 * `PanelTabTrigger` so the tabs look like `PanelTab`. Pass `animated` to slide
 * the active chip between tabs.
 */
export function PanelTabList(props: ComponentProps<typeof TabsList>) {
  return (
    <TabsList
      animated={false}
      {...props}
      className={cn(
        'gap-1 bg-transparent p-0 group-data-horizontal/tabs:h-auto',
        props.className,
      )}
    />
  )
}

/** A Radix tab trigger with the `PanelTab` look: 28px tall, the selected one a bordered chip. */
export function PanelTabTrigger(props: ComponentProps<typeof TabsTrigger>) {
  return (
    <TabsTrigger
      {...props}
      className={cn(
        'h-7 flex-none rounded-[calc(var(--radius)-3px)] px-2',
        'data-active:border-accent data-active:bg-popover group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:border-accent dark:data-active:bg-popover',
        'group-data-animated/tabs-list:data-active:border-transparent group-data-animated/tabs-list:data-active:bg-transparent dark:group-data-animated/tabs-list:data-active:border-transparent dark:group-data-animated/tabs-list:data-active:bg-transparent',
        '[&_[data-slot=tabs-indicator]]:border-accent [&_[data-slot=tabs-indicator]]:bg-popover [&_[data-slot=tabs-indicator]]:shadow-none dark:[&_[data-slot=tabs-indicator]]:border-accent dark:[&_[data-slot=tabs-indicator]]:bg-popover',
        props.className,
      )}
    />
  )
}
