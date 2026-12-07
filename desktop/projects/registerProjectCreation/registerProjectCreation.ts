import { createHash } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import {
  app,
  dialog,
  ipcMain,
  shell,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'

import type {
  ProjectCreationResult,
  ProjectDestination,
} from '../../../src/lib/projectCreation/projectCreation'
import type { Files } from '../../../src/core/repositories/readProjects/readProjects'
import {
  createProject,
  finishProjectCreation,
  hasProjectCreationCommit,
} from '../projects'

function folderIdentity(props: { directory: string }): string {
  if (realpathSync(props.directory) !== props.directory)
    throw new Error('The project folder moved.')
  const info = lstatSync(props.directory, { bigint: true })
  if (!info.isDirectory()) throw new Error('The project folder is unavailable.')
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`
}

export function registerProjectCreation(props: {
  windowFor: (event: IpcMainInvokeEvent) => BrowserWindow | undefined
  projectFiles: () => Files
  onCreated: () => void
}): void {
  const locations = new WeakMap<WebContents, string>()
  const incomplete = new WeakMap<WebContents, { directory: string; identity: string }>()
  const requireWindow = (event: IpcMainInvokeEvent): BrowserWindow => {
    const window = props.windowFor(event)
    if (!window) throw new Error('Open the Projects page first.')
    return window
  }
  const location = (event: IpcMainInvokeEvent): string =>
    locations.get(event.sender) ?? app.getPath('documents')
  const entries = path.join(app.getPath('userData'), 'unfinished-projects')
  const recordFile = (directory: string): string =>
    path.join(entries, createHash('sha256').update(directory).digest('hex'))
  const recovery = (directory: string): ProjectDestination['recovery'] => {
    try {
      const file = path.join(directory, '.git')
      const identity = `${folderIdentity({ directory })}/${folderIdentity({ directory: file })}`
      if (readFileSync(recordFile(directory), 'utf8') !== identity) return
      return hasProjectCreationCommit({ directory }).committed ? 'register' : 'commit'
    } catch {
      return
    }
  }
  const destination = (event: IpcMainInvokeEvent, input: unknown): ProjectDestination => {
    const name = typeof input === 'string' ? input.trim() : ''
    if (!name || name === '.' || name === '..' || /[/\\:\p{Cc}]/u.test(name))
      return {
        path: '',
        error: 'Enter a project name without slashes, colons, or control characters.',
      }
    const parent = location(event)
    const displayPath = path.join(parent, name)
    let directory: string
    try {
      if (!statSync(parent).isDirectory()) throw new Error()
      directory = path.join(realpathSync(parent), name)
    } catch {
      return {
        path: displayPath,
        error: 'Choose a location that exists and can be opened.',
      }
    }
    try {
      lstatSync(directory)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { path: displayPath }
      return { path: displayPath, error: 'The selected location could not be checked.' }
    }
    const pending = recovery(directory)
    return pending
      ? { path: displayPath, recovery: pending }
      : {
          path: displayPath,
          error:
            'A file or folder already uses this name. Choose a different name or location.',
        }
  }

  ipcMain.handle('project:create-location', (event) => {
    requireWindow(event)
    return location(event)
  })
  ipcMain.handle('project:create-browse', async (event) => {
    const window = requireWindow(event)
    const selected = await dialog.showOpenDialog(window, {
      title: 'Choose project location',
      buttonLabel: 'Choose location',
      defaultPath: location(event),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (selected.canceled || !selected.filePaths[0]) return null
    locations.set(event.sender, selected.filePaths[0])
    return selected.filePaths[0]
  })
  ipcMain.handle('project:create-check', (event, name: unknown) => {
    requireWindow(event)
    return destination(event, name)
  })
  ipcMain.handle(
    'project:create',
    (event, name: unknown, retry: unknown): ProjectCreationResult => {
      requireWindow(event)
      const checked = destination(event, name)
      if (checked.error) return { status: 'failed', error: checked.error }
      if (checked.recovery && retry !== true)
        return {
          status: 'failed',
          error: 'This project has unfinished setup.',
          recovery: checked.recovery,
          reveal: true,
        }
      if (!checked.recovery && retry === true)
        return {
          status: 'failed',
          error: 'The unfinished project folder is no longer available.',
        }
      const directory = path.join(
        realpathSync(location(event)),
        path.basename(checked.path),
      )
      try {
        const files = props.projectFiles()
        const { project } = checked.recovery
          ? finishProjectCreation({ ...files, directory })
          : createProject({
              ...files,
              directory,
              onFolder: ({ directory }) =>
                incomplete.set(event.sender, {
                  directory,
                  identity: folderIdentity({ directory }),
                }),
              onStaged: ({ directory }) => {
                mkdirSync(entries, { recursive: true, mode: 0o700 })
                writeFileSync(
                  recordFile(directory),
                  `${folderIdentity({ directory })}/${folderIdentity({ directory: path.join(directory, '.git') })}`,
                  { mode: 0o600 },
                )
              },
            })
        try {
          rmSync(recordFile(directory), { force: true })
        } catch {
          /* Registration is already complete. */
        }
        incomplete.delete(event.sender)
        try {
          props.onCreated()
        } catch {
          /* The registered project can still open. */
        }
        return { status: 'created', project }
      } catch (failure) {
        const pending = recovery(directory)
        return {
          status: 'failed',
          error: failure instanceof Error ? failure.message : String(failure),
          recovery: pending,
          reveal: Boolean(
            pending || incomplete.get(event.sender)?.directory === directory,
          ),
        }
      }
    },
  )
  ipcMain.handle('project:create-reveal', async (event, name: unknown) => {
    requireWindow(event)
    const checked = destination(event, name)
    if (!checked.path) throw new Error('The project folder is unavailable.')
    const directory = path.join(
      realpathSync(location(event)),
      path.basename(checked.path),
    )
    const partial = incomplete.get(event.sender)
    if (
      !checked.recovery &&
      (partial?.directory !== directory ||
        partial.identity !== folderIdentity({ directory }))
    )
      throw new Error('The project folder is unavailable.')
    const error = await shell.openPath(directory)
    if (error) throw new Error(error)
  })
}
