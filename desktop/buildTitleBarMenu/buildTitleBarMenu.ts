import type { MenuItemConstructorOptions } from 'electron'

import {
  resolveTitleBarMenuActions,
  type TitleBarAction,
  type TitleBarMenuState,
} from '../../src/utils/host/titleBarMenuActions/titleBarMenuActions'

export type { TitleBarAction, TitleBarMenuState }

export function buildTitleBarMenu(
  props: TitleBarMenuState & {
    onAction: (action: Exclude<TitleBarAction, 'reload'>) => void
    onReload: () => void
  },
): { items: MenuItemConstructorOptions[] } {
  const { actions } = resolveTitleBarMenuActions({
    state: {
      agentsOpen: props.agentsOpen,
      pinned: props.pinned,
      composerView: props.composerView,
      panelTabs: props.panelTabs,
      phoneQr: props.phoneQr,
    },
    surface: 'menu',
  })
  const items: MenuItemConstructorOptions[] = actions.flatMap((action, index) => {
    const entry: MenuItemConstructorOptions = {
      label: action.label,
      ...(action.accelerator
        ? { accelerator: action.accelerator, registerAccelerator: false }
        : {}),
      click: () =>
        action.id === 'reload' ? props.onReload() : props.onAction(action.id),
    }
    return index === 0 ? [entry] : [{ type: 'separator' }, entry]
  })
  return { items }
}
