import { z } from 'zod'
import { appRoute, type AppWindow } from '../appWindows/appWindow'
import type { ProjectFiles } from '../projectWindows/projectWindows'
import { revealProjectPath } from '../revealProjectPath/revealProjectPath'
import { clearProjectTransition } from '../windowCovers/windowCovers'
import {
  listProjects,
  readProjectLogo,
  readProjects,
  removeProject,
  setProjectLogoPath,
  setProjectPinned,
} from './projects'

/** The registered projects, and moving between their windows. */
export function projectRoutes(props: {
  projectFiles: () => ProjectFiles
  refreshDockMenu: () => void
  focusWindow: (target: AppWindow) => void
  openProjectWindow: (open: { directory: string }) => Promise<void>
  openProjectsWindow: () => Promise<void>
  chooseProject: (target: AppWindow) => Promise<unknown>
  initGitAndOpen: (target: AppWindow) => Promise<unknown>
}) {
  const isRegistered = (directory: string) =>
    readProjects(props.projectFiles()).projects.some((item) => item.path === directory)
  return [
    appRoute({
      channel: 'project:list',
      mode: 'invoke',
      sender: 'appFrame',
      args: [z.unknown()],
      handle: ({ args: [options] }) => {
        const opts = (options ?? {}) as { logos?: unknown; counts?: unknown }
        const logos = opts.logos === true
        const counts = opts.counts === true
        return logos || counts
          ? listProjects(props.projectFiles(), { logos, counts })
          : readProjects(props.projectFiles())
      },
    }),
    appRoute({
      channel: 'project:logo',
      mode: 'invoke',
      sender: 'appFrame',
      refused: { value: {} },
      handle: ({ target }) =>
        target.projectsScreen ? {} : readProjectLogo({ directory: target.project }),
    }),
    appRoute({
      channel: 'project:set-pinned',
      mode: 'invoke',
      sender: 'window',
      denied: 'Invalid project pin request.',
      args: [z.string(), z.boolean()],
      handle: ({ args: [directory, pinned] }) => {
        const result = setProjectPinned({ ...props.projectFiles(), directory, pinned })
        props.refreshDockMenu()
        return result
      },
    }),
    appRoute({
      channel: 'project:set-logo-path',
      mode: 'invoke',
      sender: 'window',
      denied: 'Invalid project logo path.',
      args: [z.string()],
      handle: ({ target, args: [logoPath] }) =>
        setProjectLogoPath({
          ...props.projectFiles(),
          directory: target.project,
          logoPath,
        }),
    }),
    appRoute({
      channel: 'project:reveal',
      mode: 'invoke',
      sender: 'window',
      denied: 'Open a project before showing its folder.',
      args: [z.unknown()],
      handle: async ({ target, args: [relativePath] }) => {
        if (target.projectsScreen)
          throw new Error('Open a project before showing its folder.')
        await revealProjectPath({ projectRoot: target.project, relativePath })
      },
    }),
    appRoute({
      channel: 'project:remove',
      mode: 'invoke',
      sender: 'window',
      denied: 'Open a project before removing it.',
      handle: async ({ target }) => {
        if (target.projectsScreen) throw new Error('Open a project before removing it.')
        const { window, project } = target
        const result = removeProject({ ...props.projectFiles(), directory: project })
        props.refreshDockMenu()
        // The removed project's window closes; the Projects window takes over.
        await props.openProjectsWindow()
        window.close()
        return result
      },
    }),
    appRoute({
      channel: 'project:home',
      mode: 'invoke',
      sender: 'window',
      handle: () => props.openProjectsWindow(),
    }),
    appRoute({
      channel: 'project:open',
      mode: 'invoke',
      sender: 'window',
      denied: 'Project is not registered.',
      args: [z.string(), z.unknown()],
      handle: async ({ target, args: [directory, options] }) => {
        if (!isRegistered(directory)) throw new Error('Project is not registered.')
        // A caller that keeps its page (App Settings) only brings the project's
        // window forward; it is never navigated or closed.
        const keepCaller =
          typeof options === 'object' &&
          options !== null &&
          (options as { keepCaller?: unknown }).keepCaller === true
        const ownProject = !target.projectsScreen && target.project === directory
        if (keepCaller && ownProject) return props.focusWindow(target)
        // A project window asking for its own project just goes to its home.
        if (!keepCaller && ownProject && target.serverUrl) {
          await target.window.loadURL(target.serverUrl + '/#/')
          return
        }
        await props.openProjectWindow({ directory })
      },
    }),
    appRoute({
      channel: 'project:home-ready',
      mode: 'send',
      sender: 'window',
      handle: ({ target }) => clearProjectTransition(target),
    }),
    appRoute({
      channel: 'project:choose',
      mode: 'invoke',
      sender: 'window',
      handle: ({ target }) => props.chooseProject(target),
    }),
    appRoute({
      channel: 'project:init-git',
      mode: 'invoke',
      sender: 'projectsScreen',
      handle: async ({ target }) => {
        await props.initGitAndOpen(target)
      },
    }),
  ]
}
