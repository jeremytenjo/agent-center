import { app, Menu } from 'electron'
import { buildDockMenu } from './buildDockMenu'

type DockMenu = Parameters<typeof buildDockMenu>[0]

/** Rebuilds the macOS Dock menu from the registered projects. */
export function refreshDockMenu(props: {
  projects: DockMenu['projects']
  openProjectWindow: (directory: string) => Promise<void>
  openProjectsWindow: () => Promise<void>
  reportError: (error: unknown) => unknown
}): void {
  if (process.platform !== 'darwin' || !app.dock) return
  const { items } = buildDockMenu({
    projects: props.projects,
    openProject: (directory) => {
      void props.openProjectWindow(directory).catch(props.reportError)
    },
    showProjects: () => {
      void props.openProjectsWindow().catch(props.reportError)
    },
  })
  app.dock.setMenu(Menu.buildFromTemplate(items))
}
