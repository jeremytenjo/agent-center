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
  /** Scheduled posts being published now and how many wait. */
  posting?: string
  /** Agents running now across projects; computer use ones are marked. */
  runningAgents?: {
    project: string
    projectPath?: string
    title: string
    computerUse: boolean
  }[]
}
/** Menu data is derived from the active project server and local project registry. */
type TrayItem = {
  label?: string
  type?: 'separator'
  enabled?: boolean
  sublabel?: string
  click?: () => void
  submenu?: TrayItem[]
  /** A system icon: `computer-use` marks an agent using computer use. */
  icon?: 'computer-use'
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
    ...(props.posting ? [{ label: props.posting, enabled: false }] : []),
    ...runningAgentItems(props),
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
/** The Running agents section: one row per agent, computer use ones marked. */
function runningAgentItems(props: TrayProps): TrayItem[] {
  if (!props.runningAgents?.length) return []
  return [
    { type: 'separator' },
    { label: `Running agents · ${props.runningAgents.length}`, enabled: false },
    ...props.runningAgents.map((agent): TrayItem => {
      const path = agent.projectPath
      return {
        label: agent.title,
        sublabel: agent.computerUse
          ? `${agent.project} · Using computer use`
          : agent.project,
        ...(agent.computerUse ? { icon: 'computer-use' as const } : {}),
        ...(path ? { click: () => props.openProject(path) } : { enabled: false }),
      }
    }),
  ]
}

/** Shown in the menu bar badge while any agent is using computer use. */
const COMPUTER_USE_BADGE = '🖥'
/** Shown, with the number of posts waiting, while scheduled posts are published. */
const POSTING_BADGE = '📤'

/**
 * Menu bar text beside the icon: the computer use icon while an agent is using
 * computer use, the outbox and the number of scheduled posts queued while they
 * are being published, then the unread notification count; or nothing.
 */
function trayCountTitle(props: {
  count: number
  computerUse?: boolean
  posting?: { queued: number }
}): string {
  const count = props.count <= 0 ? '' : props.count > 99 ? '99+' : String(props.count)
  return [
    props.computerUse ? COMPUTER_USE_BADGE : '',
    props.posting
      ? `${POSTING_BADGE}${props.posting.queued > 0 ? props.posting.queued : ''}`
      : '',
    count,
  ]
    .filter(Boolean)
    .join(' ')
}

export { buildTrayMenu, trayCountTitle }
