/** Menu data is derived from the active project server and local project registry. */
function buildTrayMenu(props) {
  const projects = props.projects.map((project) => ({
    label: project.name,
    enabled: project.available,
    sublabel: project.path,
    click: () => props.openProject(project.path),
  }))
  const previews = props.previews.map((preview) => ({
    label: `${preview.label} · ${preview.state}${preview.port ? ` · ${preview.port}` : ''}`,
    submenu: [
      { label: preview.state === 'stopped' || preview.state === 'failed' ? 'Start server' : 'Stop server', click: () => props.controlPreview(preview.key, preview.state === 'stopped' || preview.state === 'failed' ? 'start' : 'stop') },
    ],
  }))
  return [
    { label: 'Open Agent Center', click: props.showWindow },
    { type: 'separator' },
    { label: 'Projects', enabled: false },
    ...(projects.length ? projects : [{ label: 'No projects yet', enabled: false }]),
    { type: 'separator' },
    { label: props.currentProject ? `Servers · ${props.currentProject}` : 'Servers', enabled: false },
    { label: props.serverRunning ? `Agent Center server · running${props.serverPort ? ` · ${props.serverPort}` : ''}` : 'Agent Center server · stopped', enabled: false },
    ...(previews.length ? previews : [{ label: props.serverRunning ? 'No agent preview servers' : 'Open a project to manage its servers', enabled: false }]),
    { type: 'separator' },
    { label: 'Quit Agent Center', click: props.quit },
  ]
}
module.exports = { buildTrayMenu }
