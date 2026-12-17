import type { ComponentProps, ReactNode } from 'react'
import { DockviewDefaultTab, type IDockviewPanelHeaderProps } from 'dockview-react'
import { cn } from 'cn'
import { TabsList, TabsTrigger } from '../ui/tabs'

/**
 * Class for a Dockview whose tabs are panel tabs: put it on the DockviewReact
 * `className`. The selected tab is a bordered chip and the others stay clear.
 */
export const panelTabsClassName = 'agent-center-panel-tabs'

/**
 * A tab inside a panel's Dockview: an optional icon, the panel title and a
 * close button. Use it as the Dockview's tab component together with
 * `panelTabsClassName`.
 */
export function PanelTab(props: {
  tab: IDockviewPanelHeaderProps
  icon?: ReactNode
  tooltip?: string
  hideClose?: boolean
  onClose?: () => void
  className?: string
}) {
  const { tab } = props
  return (
    <div
      className={cn(
        'flex h-full min-w-0 items-center gap-1.5 [&_.dv-default-tab]:min-w-0 [&_.dv-default-tab-action]:shrink-0 [&_.dv-default-tab-content]:min-w-0 [&_.dv-default-tab-content]:truncate',
        props.className,
      )}
      title={props.tooltip}
    >
      {props.icon}
      <DockviewDefaultTab
        api={tab.api}
        containerApi={tab.containerApi}
        params={tab.params}
        tabLocation={tab.tabLocation}
        hideClose={props.hideClose}
        closeActionOverride={props.onClose}
      />
    </div>
  )
}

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
        'focus-visible:ring-2 focus-visible:ring-ring',
        props.className,
      )}
    />
  )
}
