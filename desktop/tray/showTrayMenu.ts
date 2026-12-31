import { Menu, nativeImage, type MenuItemConstructorOptions, type Tray } from 'electron'
import path from 'node:path'
import type { AppWindow } from '../appWindows/appWindow'
import { quitForReal } from '../quitPolicy/quitPolicy'
import { buildTrayMenu } from './tray'
import { postingQueueLine, readPostingQueue } from './postingQueue/postingQueue'
import { readRunningAgents } from './runningAgents/runningAgents'

type TrayMenu = Parameters<typeof buildTrayMenu>[0]

/** Pops up the menu bar menu for the project window used last. */
export async function showTrayMenu(props: {
  tray: Tray
  /** Servers belong to the project window used last. */
  current: AppWindow | undefined
  projects: TrayMenu['projects']
  background: TrayMenu['background']
  /** The Personal Assistant's global workspace, whose agents are listed too. */
  personalRoot: string
  openProjectsWindow: () => Promise<void>
  openProjectWindow: (directory: string) => Promise<void>
  reportError: (error: unknown) => unknown
}): Promise<void> {
  const { current, reportError } = props
  const serverUrl = current?.serverUrl
  const server = current?.server
  let previews = []
  if (serverUrl) {
    try {
      const response = await fetch(serverUrl + '/api/desktop/previews', {
        signal: AbortSignal.timeout(1000),
      })
      if (response.ok) previews = (await response.json()).previews
    } catch {}
  }
  const items = buildTrayMenu({
    projects: props.projects,
    previews,
    currentProject: current ? path.basename(current.project) : undefined,
    serverRunning: Boolean(
      server && server.exitCode === null && server.signalCode === null,
    ),
    serverPort: serverUrl ? new URL(serverUrl).port : undefined,
    showWindow: () => {
      void props.openProjectsWindow().catch(reportError)
    },
    openProject: (directory) => {
      void props.openProjectWindow(directory).catch(reportError)
    },
    controlPreview: (key, action) => {
      if (!serverUrl) return
      void fetch(serverUrl + '/api/desktop/previews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, action }),
      })
        .then((response) => {
          if (!response.ok) throw new Error('Could not change the preview server.')
          return response.json()
        })
        .catch(reportError)
    },
    // The only quit that leaves the menu bar too.
    quit: quitForReal,
    background: props.background,
    posting: postingQueueLine(await postingQueue(props)),
    runningAgents: runningAgentRows(props),
  })
  props.tray.popUpContextMenu(Menu.buildFromTemplate(items.map(nativeItem)))
}

async function postingQueue(props: { projects: TrayMenu['projects'] }) {
  return readPostingQueue({
    directories: props.projects
      .filter((project) => project.available)
      .map((project) => project.path),
  }).catch(() => ({ queue: undefined }))
}

function runningAgentRows(props: {
  projects: TrayMenu['projects']
  personalRoot: string
}): TrayMenu['runningAgents'] {
  const available = props.projects.filter((project) => project.available)
  const { agents } = readRunningAgents({
    roots: [
      ...available.map((project) => ({ name: project.name, path: project.path })),
      { name: 'Personal Assistant', path: props.personalRoot },
    ],
  })
  return agents.map(({ root, ...agent }) => ({
    ...agent,
    // Personal Assistant conversations have no project window to open.
    ...(root === props.personalRoot ? {} : { projectPath: root }),
  }))
}

type Item = ReturnType<typeof buildTrayMenu>[number]

/** Gives marked rows their system icon (an SF Symbol, as a template image). */
function nativeItem(item: Item): MenuItemConstructorOptions {
  const { icon, submenu, ...rest } = item
  return {
    ...rest,
    ...(submenu ? { submenu: submenu.map(nativeItem) } : {}),
    ...(icon === 'computer-use' ? { icon: computerUseIcon() } : {}),
  }
}

function computerUseIcon() {
  const image = nativeImage.createFromNamedImage('desktopcomputer')
  if (image.isEmpty()) return undefined
  const sized = image.resize({ height: 14 })
  sized.setTemplateImage(true)
  return sized
}
