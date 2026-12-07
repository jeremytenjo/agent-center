import { existsSync } from 'node:fs'
import path from 'node:path'
import type { BrowserWindow, WebContents } from 'electron'

import { runGitOrThrowSync } from '../../../src/core/git/runGit/runGit'
import type { ProjectInitStep } from '../../../src/lib/projectInitialization/projectInitialization'
import type { ProjectInit } from '../../projectInit/projectInit'

/** What Add existing project answers the page that asked. */
export type ChooseProjectResult =
  | { status: 'canceled' }
  | { status: 'opened' }
  /** The folder has no Git yet; the Projects page offers `git init` first. */
  | { status: 'needs-git'; name: string }

type ChooserWindow = {
  window: BrowserWindow
  projectsScreen: boolean
  serverUrl?: string
}

const addSteps: Omit<ProjectInitStep, 'status'>[] = [
  { id: 'git', label: 'Check Git repository' },
  { id: 'server', label: 'Start project server' },
  { id: 'framework', label: 'Detect framework' },
  { id: 'inspector', label: 'Prepare inspect element' },
  { id: 'open', label: 'Open project' },
]

/**
 * Add existing project: pick a folder and open it in its own window. On the
 * Projects page a folder without Git is not refused: the page offers to run
 * `git init` there, and only for the folder the person just picked.
 */
export function createProjectChooser<Target extends ChooserWindow>(deps: {
  showOpenDialog: (window: BrowserWindow) => Promise<string | null>
  createProjectInit: (
    target: Target,
    props: {
      flow: 'add'
      projectName: string
      steps: Omit<ProjectInitStep, 'status'>[]
    },
  ) => ProjectInit
  openProjectWindow: (props: {
    directory: string
    init?: ProjectInit
    keepProjectsWindow?: boolean
  }) => Promise<void>
  projectWindow: (directory: string) => { serverUrl?: string } | undefined
  prepareInspector: (props: { url: string; init: ProjectInit }) => Promise<void>
  closeProjectsWindow: () => void
}) {
  const awaitingGit = new WeakMap<WebContents, string>()

  const open = async (target: Target, directory: string): Promise<void> => {
    // The Projects page shows the steps while the project opens in its own
    // window; the new window shows the loading skeleton.
    const init = target.projectsScreen
      ? deps.createProjectInit(target, {
          flow: 'add',
          projectName: path.basename(directory),
          steps: addSteps,
        })
      : undefined
    try {
      await deps.openProjectWindow({ directory, init, keepProjectsWindow: Boolean(init) })
      const project = deps.projectWindow(directory)
      if (init && project?.serverUrl)
        await deps.prepareInspector({ url: project.serverUrl, init })
      init?.finish()
      if (init) deps.closeProjectsWindow()
    } catch (error) {
      init?.fail(error)
      throw error
    }
  }

  return {
    chooseProject: async (target: Target): Promise<ChooseProjectResult> => {
      const directory = await deps.showOpenDialog(target.window)
      if (!directory) return { status: 'canceled' }
      if (target.projectsScreen && !existsSync(path.join(directory, '.git'))) {
        awaitingGit.set(target.window.webContents, directory)
        return { status: 'needs-git', name: path.basename(directory) }
      }
      await open(target, directory)
      return { status: 'opened' }
    },
    /** Runs `git init` in the folder this window just picked, then opens it. */
    initGitAndOpen: async (target: Target): Promise<void> => {
      const directory = awaitingGit.get(target.window.webContents)
      if (!directory) throw new Error('Choose the folder again.')
      if (!existsSync(path.join(directory, '.git')))
        runGitOrThrowSync({ root: directory, args: ['init'] })
      await open(target, directory)
      // Kept until it opens, so Try again works after a failed start.
      awaitingGit.delete(target.window.webContents)
    },
  }
}
