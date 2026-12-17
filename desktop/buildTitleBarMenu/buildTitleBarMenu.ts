import type { MenuItemConstructorOptions } from 'electron'

type TitleBarAction =
  | 'toggle-agents'
  | 'toggle-pin'
  | 'toggle-composer-view'
  | 'open-app-settings'
  | 'open-panel-tabs'
  | 'open-phone-qr'

export type TitleBarMenuState = {
  agentsOpen?: boolean
  pinned?: boolean
  composerView?: boolean
  /** The project page offers the Panel Tabs checklist. */
  panelTabs?: boolean
  /** Project pages in the desktop app offer a QR code to open the project on a phone. */
  phoneQr?: boolean
}

export function buildTitleBarMenu(
  props: TitleBarMenuState & {
    onAction: (action: TitleBarAction) => void
    onReload: () => void
  },
): { items: MenuItemConstructorOptions[] } {
  const items: MenuItemConstructorOptions[] = []
  if (typeof props.agentsOpen === 'boolean') {
    items.push(
      {
        label: props.agentsOpen ? 'Hide Agents Sidebar' : 'Show Agents Sidebar',
        // The renderer owns the shortcut. The native menu only displays it.
        accelerator: 'CmdOrCtrl+B',
        registerAccelerator: false,
        click: () => props.onAction('toggle-agents'),
      },
      { type: 'separator' },
    )
  }
  if (!props.pinned) {
    items.push(
      { label: 'Pin to Top', click: () => props.onAction('toggle-pin') },
      { type: 'separator' },
    )
  }
  // Composer View is a project-page mode, like the agents rail. It leaves the
  // window through the title bar icon, as Pin to Top does.
  if (typeof props.agentsOpen === 'boolean' && !props.composerView) {
    items.push(
      { label: 'Composer View', click: () => props.onAction('toggle-composer-view') },
      { type: 'separator' },
    )
  }
  // A native menu closes on every click, so the tab checklist opens in the
  // page, where it stays open while tabs are toggled.
  if (typeof props.agentsOpen === 'boolean' && !props.composerView && props.panelTabs) {
    items.push(
      { label: 'Panel Tabs…', click: () => props.onAction('open-panel-tabs') },
      { type: 'separator' },
    )
  }
  if (props.phoneQr) {
    items.push(
      { label: 'Open on Phone…', click: () => props.onAction('open-phone-qr') },
      { type: 'separator' },
    )
  }
  items.push(
    { label: 'Agent Center Settings', click: () => props.onAction('open-app-settings') },
    { type: 'separator' },
    { label: 'Reload', click: props.onReload },
  )
  return { items }
}
