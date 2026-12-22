import type { KeyboardShortcutActionId } from '../../../schemas/keyboardShortcut.schema'

export type TitleBarAction =
  | 'toggle-agents'
  | 'toggle-pin'
  | 'toggle-composer-view'
  | 'open-panel-tabs'
  | 'open-phone-qr'
  | 'open-phone-app-on-mac'
  | 'open-app-settings'
  | 'reload'

export type TitleBarMenuState = {
  agentsOpen?: boolean
  pinned?: boolean
  composerView?: boolean
  /** The project page offers the Panel Tabs checklist. */
  panelTabs?: boolean
  /** Project pages in the desktop app offer a QR code to open the project on a phone. */
  phoneQr?: boolean
  /** The desktop app can open the phone app in the Mac's browser, on any page. */
  phoneApp?: boolean
}

export type TitleBarMenuIcon =
  | 'panel-left'
  | 'pin'
  | 'message-circle-more'
  | 'columns'
  | 'smartphone'
  | 'settings'
  | 'rotate-cw'

export type TitleBarMenuActionDefinition = {
  id: TitleBarAction
  label: (props: TitleBarMenuState) => string
  keywords: string[]
  icon: TitleBarMenuIcon
  /** Native menu accelerator display (Electron). */
  accelerator?: string
  /** Keyboard shortcut action id for the command palette badge. */
  shortcutActionId?: KeyboardShortcutActionId
  /** Whether this option appears in the native title bar `...` menu. */
  inTitleBarMenu: (props: TitleBarMenuState) => boolean
  /** Whether this option appears in the command palette (defaults to `inTitleBarMenu`). */
  inCommandPalette?: (props: TitleBarMenuState) => boolean
}

export type ResolvedTitleBarMenuAction = {
  id: TitleBarAction
  label: string
  keywords: string[]
  icon: TitleBarMenuIcon
  accelerator?: string
  shortcutActionId?: KeyboardShortcutActionId
}

/**
 * Single source of truth for the title bar `...` menu and its mirrored
 * entries under Actions in the command palette. Add new options here so both
 * surfaces stay in sync automatically.
 */
export const TITLE_BAR_MENU_ACTIONS: TitleBarMenuActionDefinition[] = [
  {
    id: 'toggle-agents',
    label: (state) => (state.agentsOpen ? 'Hide Agents Sidebar' : 'Show Agents Sidebar'),
    keywords: ['toggle', 'agents', 'sidebar', 'rail', 'hide', 'show'],
    icon: 'panel-left',
    // The renderer owns the shortcut. The native menu only displays it.
    accelerator: 'CmdOrCtrl+B',
    shortcutActionId: 'toggle-agents',
    inTitleBarMenu: (state) => typeof state.agentsOpen === 'boolean',
  },
  {
    id: 'toggle-pin',
    label: (state) => (state.pinned ? 'Unpin from Top' : 'Pin to Top'),
    keywords: ['pin', 'unpin', 'top', 'always on top', 'float', 'window'],
    icon: 'pin',
    inTitleBarMenu: (state) => !state.pinned,
    inCommandPalette: () => true,
  },
  {
    id: 'toggle-composer-view',
    label: (state) => (state.composerView ? 'Exit Composer View' : 'Composer View'),
    keywords: ['composer', 'view', 'focus', 'narrow', 'rail', 'exit'],
    icon: 'message-circle-more',
    // Composer View is a project-page mode, like the agents rail. In the title
    // bar it leaves the window through the title bar icon, as Pin to Top does.
    inTitleBarMenu: (state) =>
      typeof state.agentsOpen === 'boolean' && !state.composerView,
    inCommandPalette: (state) => typeof state.agentsOpen === 'boolean',
  },
  {
    id: 'open-panel-tabs',
    label: () => 'Panel Tabs…',
    keywords: ['panel', 'tabs', 'hide', 'show', 'customize', 'workspace'],
    icon: 'columns',
    // A native menu closes on every click, so the tab checklist opens in the
    // page, where it stays open while tabs are toggled.
    inTitleBarMenu: (state) =>
      typeof state.agentsOpen === 'boolean' &&
      !state.composerView &&
      Boolean(state.panelTabs),
  },
  {
    id: 'open-phone-qr',
    label: () => 'Open on Phone…',
    keywords: ['phone', 'mobile', 'qr', 'remote', 'pair'],
    icon: 'smartphone',
    inTitleBarMenu: (state) => Boolean(state.phoneQr),
  },
  {
    id: 'open-phone-app-on-mac',
    label: () => 'Open Phone App on This Mac',
    keywords: ['phone', 'pwa', 'mobile', 'mac', 'browser', 'pair', 'preview'],
    icon: 'smartphone',
    inTitleBarMenu: () => false,
    inCommandPalette: (state) => Boolean(state.phoneApp),
  },
  {
    id: 'open-app-settings',
    label: () => 'Agent Center Settings',
    keywords: ['settings', 'preferences', 'app', 'agent center', 'providers'],
    icon: 'settings',
    inTitleBarMenu: () => true,
  },
  {
    id: 'reload',
    label: () => 'Reload',
    keywords: ['reload', 'restart', 'app', 'window'],
    icon: 'rotate-cw',
    inTitleBarMenu: () => true,
  },
]

export function resolveTitleBarMenuActions(props: {
  state: TitleBarMenuState
  surface: 'menu' | 'command-palette'
}): { actions: ResolvedTitleBarMenuAction[] } {
  const actions = TITLE_BAR_MENU_ACTIONS.filter((definition) => {
    if (props.surface === 'command-palette' && definition.inCommandPalette) {
      return definition.inCommandPalette(props.state)
    }
    return definition.inTitleBarMenu(props.state)
  }).map((definition): ResolvedTitleBarMenuAction => ({
    id: definition.id,
    label: definition.label(props.state),
    keywords: definition.keywords,
    icon: definition.icon,
    ...(definition.accelerator ? { accelerator: definition.accelerator } : {}),
    ...(definition.shortcutActionId
      ? { shortcutActionId: definition.shortcutActionId }
      : {}),
  }))
  return { actions }
}
