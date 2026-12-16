import { Menu } from 'electron'

/**
 * The application menu. Quit (⌘Q) goes through `quit` instead of the built-in
 * role, so Agent Center can stay in the menu bar for the Project Wheel; Quit in
 * the menu bar menu always quits.
 */
export function installApplicationMenu(props: {
  appName: string
  openProjects: () => void
  closeActiveTab: () => void
  quit: () => void
}): void {
  const isMac = process.platform === 'darwin'
  const quit: Electron.MenuItemConstructorOptions = {
    label: isMac ? `Quit ${props.appName}` : 'Quit',
    accelerator: 'CmdOrCtrl+Q',
    click: props.quit,
  }
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: props.appName,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              quit,
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Show Projects', click: props.openProjects },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: props.closeActiveTab },
        { type: 'separator' },
        // On macOS ⌘Q belongs to the app menu's item; this one has no shortcut.
        isMac ? { ...quit, accelerator: undefined } : quit,
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        ...(isMac
          ? [
              { role: 'zoom' as const },
              { type: 'separator' as const },
              { role: 'front' as const },
            ]
          : []),
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
