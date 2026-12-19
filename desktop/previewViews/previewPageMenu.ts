import { Menu, shell, type WebContentsView } from 'electron'
import type { AppWindow } from '../appWindows/appWindow'

export function togglePreviewDevTools(content: Electron.WebContents): void {
  if (content.isDevToolsOpened()) content.closeDevTools()
  else content.openDevTools({ mode: 'right' })
}

export function changePreviewZoom(
  content: Electron.WebContents,
  action: 'in' | 'out' | 'reset',
): void {
  const level =
    action === 'reset' ? 0 : content.getZoomLevel() + (action === 'in' ? 0.5 : -0.5)
  content.setZoomLevel(Math.max(-5, Math.min(5, level)))
}

/** The right-click menu of a preview page. */
export function showPreviewPageMenu(
  target: AppWindow,
  id: string,
  view: WebContentsView,
  selection?: string,
): void {
  const { window } = target
  const content = view.webContents
  const notify = (action: string) => {
    if (window && !window.isDestroyed())
      window.webContents.send('preview:menu-action', { id, action })
  }
  const external = () => {
    const address = content.getURL()
    if (address && /^https?:/i.test(address)) void shell.openExternal(address)
  }
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Copy',
      accelerator: 'CmdOrCtrl+C',
      registerAccelerator: false,
      enabled: selection === undefined || Boolean(selection.trim()),
      click: () => content.copy(),
    },
    { type: 'separator' },
    { label: 'New Tab', click: () => notify('new-tab') },
    { type: 'separator' },
    {
      label: 'Zoom In',
      accelerator: 'CmdOrCtrl+Plus',
      registerAccelerator: false,
      click: () => changePreviewZoom(content, 'in'),
    },
    {
      label: 'Zoom Out',
      accelerator: 'CmdOrCtrl+-',
      registerAccelerator: false,
      click: () => changePreviewZoom(content, 'out'),
    },
    {
      label: 'Reset Zoom',
      accelerator: 'CmdOrCtrl+0',
      registerAccelerator: false,
      click: () => changePreviewZoom(content, 'reset'),
    },
    { type: 'separator' },
    {
      label: 'Find in Page',
      accelerator: 'CmdOrCtrl+F',
      registerAccelerator: false,
      click: () => notify('find'),
    },
    { label: 'Add to Chat', enabled: false },
    { label: 'Device Emulation', click: () => notify('device-emulation') },
    { label: 'Open in External Browser', click: external },
    { type: 'separator' },
    { label: 'History', enabled: false },
    {
      label: 'Add to Favorites',
      accelerator: 'CmdOrCtrl+D',
      registerAccelerator: false,
      enabled: /^https?:/i.test(content.getURL()),
      click: () => notify('add-favorite'),
    },
    { label: 'Site Permissions', enabled: false },
    { label: 'Clear Storage (Global)', click: () => notify('clear-storage') },
    { type: 'separator' },
    { label: 'Browser Settings', enabled: false },
  ]
  Menu.buildFromTemplate(template).popup({ window })
}
