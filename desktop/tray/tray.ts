type TrayProps = {
  projects: { name: string; path: string; available: boolean }[]
  previews: { key: string; label: string; state: string; port?: number }[]
  currentProject?: string
  serverRunning: boolean
  serverPort?: string | number
  showWindow: () => void
  openProject: (path: string) => void
  controlPreview: (key: string, action: 'start' | 'stop') => void
  quit: () => void
  /** Set while scheduled work (jobs, posts) is running: what runs next. */
  background?: string
}
/** Menu data is derived from the active project server and local project registry. */
type TrayItem = {
  label?: string
  type?: 'separator'
  enabled?: boolean
  sublabel?: string
  click?: () => void
  submenu?: TrayItem[]
}
function buildTrayMenu(props: TrayProps): TrayItem[] {
  const projects = props.projects.map((project) => ({
    label: project.name,
    enabled: project.available,
    sublabel: project.path,
    click: () => props.openProject(project.path),
  }))
  const previews = props.previews.map((preview) => ({
    label: `${preview.label} · ${preview.state}${preview.port ? ` · ${preview.port}` : ''}`,
    submenu: [
      {
        label:
          preview.state === 'stopped' || preview.state === 'failed'
            ? 'Start server'
            : 'Stop server',
        click: () =>
          props.controlPreview(
            preview.key,
            preview.state === 'stopped' || preview.state === 'failed' ? 'start' : 'stop',
          ),
      },
    ],
  }))
  return [
    { label: 'Open Agent Center', click: props.showWindow },
    ...(props.background
      ? [
          { label: 'Agent Center, running in the background', enabled: false },
          { label: props.background, enabled: false },
        ]
      : []),
    { type: 'separator' },
    { label: 'Projects', enabled: false },
    ...(projects.length ? projects : [{ label: 'No projects yet', enabled: false }]),
    { type: 'separator' },
    {
      label: props.currentProject ? `Servers · ${props.currentProject}` : 'Servers',
      enabled: false,
    },
    {
      label: props.serverRunning
        ? `Agent Center server · running${props.serverPort ? ` · ${props.serverPort}` : ''}`
        : 'Agent Center server · stopped',
      enabled: false,
    },
    ...(previews.length
      ? previews
      : [
          {
            label: props.serverRunning
              ? 'No agent preview servers'
              : 'Open a project to manage its servers',
            enabled: false,
          },
        ]),
    { type: 'separator' },
    { label: 'Quit Agent Center', click: props.quit },
  ]
}
/** Menu bar text beside the icon: the unread notification count, or nothing. */
function trayCountTitle(props: { count: number }): string {
  if (props.count <= 0) return ''
  return props.count > 99 ? '99+' : String(props.count)
}

export { buildTrayMenu, trayCountTitle }
