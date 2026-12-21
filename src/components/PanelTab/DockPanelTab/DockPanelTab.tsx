import type { ReactNode } from 'react'
import { DockviewDefaultTab, type IDockviewPanelHeaderProps } from 'dockview-react'
import { cn } from 'cn'

/**
 * A tab inside a panel's Dockview: an optional icon, the panel title and a
 * close button. Use it as the Dockview's tab component together with
 * `panelTabsClassName` from `PanelTab`.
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
