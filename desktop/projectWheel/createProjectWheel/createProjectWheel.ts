import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

import { globalShortcut, screen, type BrowserWindow } from 'electron'
import { z, ZodError } from 'zod'

import { acceleratorHoldModifiers } from '../../../src/modules/projectWheel/core/shortcutAccelerator/shortcutAccelerator'
import {
  type HoldModifier,
  type ProjectRequest,
  type WheelGlobalPage,
} from '../../../src/modules/projectWheel/core/projectWheelTypes'
import { type ProjectWheelStatus } from '../../../src/modules/projectWheel/core/projectWheelSettings/projectWheelSettings'
import { runningAgentCount } from '../../hostUpdater/hostUpdater'
import { ipcRouteFor, type IpcSenders } from '../../ipcRoutes/ipcRoute'
import { readProjectLogo } from '../../projects/projects'
import { createWheelActivator } from '../activateWheelItem/activateWheelItem'
import { createOverlayWindow } from '../createOverlayWindow/createOverlayWindow'
import { createProjectWheelOverlay } from '../projectWheelOverlay/projectWheelOverlay'
import {
  readProjectWheelSettings,
  writeProjectWheelSettings,
} from '../projectWheelSettingsFile/projectWheelSettingsFile'
import { createProjectWheelShortcut } from '../projectWheelShortcut/projectWheelShortcut'
import { createProjectWheelState } from '../projectWheelState/projectWheelState'
import { watchAgentActivity } from '../watchAgentActivity/watchAgentActivity'

/** Where `vite build --mode project-wheel` writes the overlay page. */
export const projectWheelPage = (buildDirectory: string): string =>
  path.join(buildDirectory, 'project-wheel', 'projectWheel.html')

/** Changes when the overlay page or its preload is rebuilt. */
const pageVersion = (files: string[]): string =>
  files
    .map((file) => {
      try {
        return String(statSync(file).mtimeMs)
      } catch {
        return 'missing'
      }
    })
    .join(':')

/**
 * The Project Wheel: a global shortcut that opens a radial project switcher
 * over whatever app has focus. It reads projects, windows and agents from the
 * host's existing state and switches through the host's own window actions.
 */
export function createProjectWheel<T extends { window: BrowserWindow }>(props: {
  /** desktop/.build, where the overlay page and its preload are built. */
  buildDirectory: string
  settingsRoot: () => string
  projects: () => { name: string; path: string; available: boolean }[]
  findWindow: (directory: string) => T | undefined
  focusWindow: (target: T) => void
  launchProject: (directory: string) => Promise<void>
  openGlobalPage: (page: WheelGlobalPage) => Promise<void>
  projectsContents: () => Electron.WebContents | undefined
  notifications: () => Promise<{
    notifications: { kind: string; projectPath: string }[]
  }>
  /** Adds or removes the login item; reports whether this build supports it. */
  openAtLogin: (enabled: boolean) => ProjectWheelStatus['login']
  reportError: (error: unknown) => void
  /**
   * Whether this build takes the global shortcut. Only Agent Center does, so the
   * wheel always opens items there and never in Preview.
   */
  ownsShortcut: boolean
}) {
  const page = projectWheelPage(props.buildDirectory)
  const preload = path.join(props.buildDirectory, 'projectWheelPreload.cjs')
  let holdModifiers: HoldModifier[] = []
  let status: ProjectWheelStatus | undefined
  let pendingRequest: ProjectRequest | null = null
  let activity: { close: () => void } | undefined

  const state = createProjectWheelState({
    projects: props.projects,
    windowState: (directory) => {
      const target = props.findWindow(directory)
      if (!target || target.window.isDestroyed()) return 'closed'
      return target.window.isMinimized() ? 'minimized' : 'open'
    },
    runningAgents: (root) => runningAgentCount({ root }).count,
    readLogo: async (directory) => (await readProjectLogo({ directory })).favicon,
    attention: async () =>
      new Set(
        (await props.notifications()).notifications
          .filter((item) => item.kind === 'merge-review')
          .map((item) => item.projectPath),
      ),
    onChange: () => overlay.update(state.snapshot().snapshot),
  })

  const overlay = wheelOverlay({
    page,
    preload,
    onClose: () => {
      activity?.close()
      activity = undefined
    },
  })
  // The Projects page takes the request when it loads or hears about it.
  const requestProject = async (request: ProjectRequest): Promise<void> => {
    pendingRequest = request
    await props.openGlobalPage('projects')
    props.projectsContents()?.send('project:new-request')
  }

  const activator = createWheelActivator<T>({
    projects: props.projects,
    findWindow: props.findWindow,
    focusWindow: props.focusWindow,
    launchProject: props.launchProject,
    openProjects: () => props.openGlobalPage('projects'),
    openGlobalPage: props.openGlobalPage,
    requestNewProject: () => requestProject('create'),
    requestExistingProject: () => requestProject('add-existing'),
  })

  const show = (): void => {
    if (overlay.isOpen()) return overlay.cycle(1)
    if (!existsSync(page)) {
      props.reportError(new Error('The Project Wheel page is not built yet.'))
      return
    }
    void overlay
      .open({ snapshot: state.snapshot().snapshot, holdModifiers })
      .catch(props.reportError)
    activity?.close()
    activity = watchAgentActivity({
      roots: props
        .projects()
        .filter((project) => project.available)
        .map((project) => project.path),
      onChange: () => overlay.update(state.snapshot().snapshot),
    })
    void state.refresh()
  }

  const shortcut = createProjectWheelShortcut({ globalShortcut, onPress: show })

  const apply = (settings: ProjectWheelStatus['settings']): ProjectWheelStatus => {
    const { registration } = props.ownsShortcut
      ? shortcut.apply(settings)
      : {
          registration: {
            registered: false,
            error:
              'The Project Wheel runs in Agent Center, so it opens items there. Preview leaves the shortcut to it.',
          },
        }
    holdModifiers = acceleratorHoldModifiers({
      accelerator: settings.shortcut,
      platform: process.platform,
    }).modifiers
    if (registration.registered && existsSync(page)) overlay.prepare()
    if (!settings.enabled) overlay.dispose()
    status = { settings, ...registration, login: props.openAtLogin(settings.openAtLogin) }
    return status
  }

  return {
    routes: wheelSettingsRoutes({
      status: () => status,
      apply,
      settingsRoot: props.settingsRoot,
      takeRequest: () => {
        const pending = pendingRequest
        pendingRequest = null
        return pending
      },
    }),
    /** What the overlay page itself calls; only the overlay may call it. */
    overlay: wheelOverlayRoutes({
      overlay,
      activate: (id) => activator.activate(id).catch(props.reportError),
    }),
    start(): void {
      apply(readProjectWheelSettings({ root: props.settingsRoot() }).settings)
      // Read logos once early so the first opening already has them.
      setTimeout(() => void state.refresh(), 3000).unref?.()
    },
    /** Pushes fresh state to an open wheel, after an inbox change for example. */
    refresh(): void {
      if (!overlay.isOpen()) return
      overlay.update(state.snapshot().snapshot)
      void state.refresh()
    },
    dispose(): void {
      activity?.close()
      shortcut.dispose()
      overlay.dispose()
    },
  }
}

function wheelOverlay({
  page,
  preload,
  onClose,
}: {
  page: string
  preload: string
  onClose: () => void
}) {
  let loadedVersion = ''
  return createProjectWheelOverlay({
    createWindow: () => {
      loadedVersion = pageVersion([page, preload])
      return createOverlayWindow({ page, preload })
    },
    // Agent Center Preview rebuilds the page while it runs; pick up a new build.
    stale: () => pageVersion([page, preload]) !== loadedVersion,
    cursorDisplay: () => {
      const cursor = screen.getCursorScreenPoint()
      // The work area keeps the wheel clear of the menu bar and the Dock.
      return { cursor, bounds: screen.getDisplayNearestPoint(cursor).workArea }
    },
    onClose,
  })
}

function wheelSettingsRoutes({
  status,
  apply,
  settingsRoot,
  takeRequest,
}: {
  status: () => ProjectWheelStatus | undefined
  apply: (settings: ProjectWheelStatus['settings']) => ProjectWheelStatus
  settingsRoot: () => string
  takeRequest: () => ProjectRequest | null
}) {
  const route = ipcRouteFor<unknown>()
  /** The wheel's settings in App Settings, and the Projects page's pending request. */
  return [
    route({
      channel: 'projectWheel:settings',
      mode: 'invoke',
      sender: 'window',
      handle: status,
    }),
    route({
      channel: 'projectWheel:save-settings',
      mode: 'invoke',
      sender: 'window',
      args: [z.unknown()],
      handle: ({ args: [input] }) => {
        try {
          return apply(
            writeProjectWheelSettings({ root: settingsRoot(), settings: input }).settings,
          )
        } catch (error) {
          if (error instanceof ZodError) throw new Error('Choose a valid shortcut.')
          throw error
        }
      },
    }),
    route({
      channel: 'project:take-new-request',
      mode: 'invoke',
      sender: 'window',
      handle: takeRequest,
    }),
  ]
}

function wheelOverlayRoutes({
  overlay,
  activate,
}: {
  overlay: ReturnType<typeof createProjectWheelOverlay>
  activate: (id: string) => Promise<unknown>
}) {
  const route = ipcRouteFor<unknown>()
  return {
    senders: {
      projectWheel: (event) => (overlay.owns(event.sender) ? overlay : undefined),
    } satisfies IpcSenders<unknown>,
    routes: [
      route({
        channel: 'projectWheel:activate',
        mode: 'invoke',
        sender: 'projectWheel',
        args: [z.string()],
        handle: async ({ args: [itemId] }) => {
          overlay.close()
          await activate(itemId)
        },
      }),
      route({
        channel: 'projectWheel:dismiss',
        mode: 'send',
        sender: 'projectWheel',
        handle: () => overlay.close(),
      }),
    ],
  }
}
