import type { MenuItemConstructorOptions } from 'electron'

type TitleBarAction = 'toggle-agents' | 'toggle-pin' | 'open-app-settings'

export function buildTitleBarMenu(props: {
  agentsOpen?: boolean
  pinned?: boolean
  onAction: (action: TitleBarAction) => void
  onReload: () => void
}): { items: MenuItemConstructorOptions[] } {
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
  items.push(
    { label: 'Agent Center Settings', click: () => props.onAction('open-app-settings') },
    { type: 'separator' },
    { label: 'Reload', click: props.onReload },
  )
  return { items }
}
