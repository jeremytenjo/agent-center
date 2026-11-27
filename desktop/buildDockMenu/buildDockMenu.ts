type DockMenuProject = {
  name: string
  path: string
  available: boolean
}

type DockMenuProps = {
  projects: DockMenuProject[]
  openProject: (path: string) => void
  showProjects: () => void
}

type DockMenuItem = {
  label?: string
  type?: 'separator'
  enabled?: boolean
  click?: () => void
}

/** macOS Dock right-click menu listing every registered project, open or not. */
function buildDockMenu(props: DockMenuProps): { items: DockMenuItem[] } {
  const projectItems: DockMenuItem[] = props.projects.map((project) => ({
    label: project.name,
    enabled: project.available,
    click: () => props.openProject(project.path),
  }))

  return {
    items: [
      { label: 'Projects', enabled: false },
      ...(projectItems.length
        ? projectItems
        : [{ label: 'No projects yet', enabled: false }]),
      { type: 'separator' },
      { label: 'Show Projects', click: props.showProjects },
    ],
  }
}

export { buildDockMenu }
export type { DockMenuItem, DockMenuProject, DockMenuProps }
