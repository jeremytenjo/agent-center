import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import { resolveUserDataDirectory } from '../resolveUserDataDirectory/resolveUserDataDirectory'

type RegistryCache = { file: string; mtimeMs: number; ids: Map<string, string> }
let registryCache: RegistryCache | null = null

const realPath = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

const inside = (child: string, parent: string): boolean => {
  const path = relative(parent, child)
  return path === '' || (!!path && !path.startsWith('..') && !path.startsWith(sep))
}

/** The projects registry the desktop host writes, read the same way by servers and the CLI. */
export function projectsRegistryFile(props: { env?: NodeJS.ProcessEnv } = {}): string {
  const env = props.env ?? process.env
  return (
    env.AGENT_CENTER_PROJECTS_FILE?.trim() ||
    join(resolveUserDataDirectory({ env }).userDataDirectory, 'projects.json')
  )
}

const registeredIds = (file: string): Map<string, string> => {
  let mtimeMs = -1
  try {
    mtimeMs = statSync(file).mtimeMs
  } catch {
    return new Map()
  }
  if (registryCache?.file === file && registryCache.mtimeMs === mtimeMs)
    return registryCache.ids
  const ids = new Map<string, string>()
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as {
      projects?: { path?: unknown; id?: unknown }[]
    }
    for (const project of value.projects ?? []) {
      if (typeof project.path !== 'string' || typeof project.id !== 'string') continue
      if (!/^[A-Za-z0-9-]{8,64}$/.test(project.id)) continue
      ids.set(resolve(project.path), project.id)
      ids.set(realPath(project.path), project.id)
    }
  } catch {
    // An unreadable registry leaves every project unregistered.
  }
  registryCache = { file, mtimeMs, ids }
  return ids
}

/** The registered id of a project root, or null when the desktop host has not registered it. */
export function registeredProjectId(props: {
  root: string
  projectsFile?: string
}): string | null {
  const ids = registeredIds(props.projectsFile ?? projectsRegistryFile())
  return ids.get(resolve(props.root)) ?? ids.get(realPath(props.root)) ?? null
}

/**
 * Written into a project's app data folder once the data its old
 * `.agent-center/` folder held has moved there. It records the project's root,
 * so the desktop host can give a project back its id if a build that did not
 * know ids rewrote the registry.
 */
export const STORAGE_MARKER = 'storage.json'

/** What the old `.agent-center/` folder in a project held that now lives in app data. */
const LEGACY_DATA = [
  'conversations',
  'conversation-attachments',
  'staged-attachments',
  'worktrees',
  'agent-runtime',
  'notifications.json',
  'dev-servers',
  'videos',
  'portfolio-schedule.json',
]

const moveCache = new Map<string, { at: number; waiting: boolean }>()

/** Whether a project's old `.agent-center/` folder still holds data that has not moved yet. */
function legacyDataWaiting(props: { root: string; target: string }): boolean {
  const key = `${props.root}\n${props.target}`
  const cached = moveCache.get(key)
  if (cached && Date.now() - cached.at < 2000) return cached.waiting
  const legacy = join(props.root, '.agent-center')
  const waiting =
    !existsSync(join(props.target, STORAGE_MARKER)) &&
    LEGACY_DATA.some((name) => existsSync(join(legacy, name)))
  moveCache.set(key, { at: Date.now(), waiting })
  return waiting
}

/** Forgets cached move states, after the desktop host moved a project's data. */
export function forgetProjectStorageState(): void {
  moveCache.clear()
}

/**
 * Where Agent Center keeps a project's machine-local data (conversations,
 * attachments, worktrees, runtime journals, notifications, video work): an app
 * data folder named by the project's registered id, so it survives moving the
 * checkout and never lands in the repository. A root that already lives in app
 * data (the global settings root) keeps its own `.agent-center/` folder. An
 * unregistered root (tests, the CLI on a project the app does not know) gets a
 * folder named by a hash of its path.
 *
 * Until the desktop host has moved a project's old `.agent-center/` data (see
 * `projectStorageMoved`), this is that old folder, so every build reads and
 * writes the same files. `legacy: false` asks for the app data folder anyway.
 */
export function projectDataDirectory(props: {
  root: string
  /** The desktop host passes its own folders; servers and the CLI derive them. */
  userDataDirectory?: string
  projectsFile?: string
  legacy?: boolean
}): string {
  const root = resolve(props.root)
  const userDataDirectory =
    props.userDataDirectory ?? resolveUserDataDirectory({}).userDataDirectory
  if (
    inside(root, userDataDirectory) ||
    inside(realPath(root), realPath(userDataDirectory))
  )
    return join(root, '.agent-center')
  const id = registeredProjectId({
    root,
    projectsFile:
      props.projectsFile ??
      (props.userDataDirectory
        ? join(props.userDataDirectory, 'projects.json')
        : undefined),
  })
  const target = id
    ? join(userDataDirectory, 'projects', id)
    : join(
        userDataDirectory,
        'projects',
        'unregistered',
        createHash('sha256').update(realPath(root)).digest('hex').slice(0, 16),
      )
  if (props.legacy !== false && legacyDataWaiting({ root, target }))
    return join(root, '.agent-center')
  return target
}

/**
 * Whether a project uses the new storage: its machine-local data in app data,
 * feature state split into a committed `state.json` and local agent records,
 * merge reviews per feature and agent types as tracked files. False until the
 * desktop host moved its old `.agent-center/` data, and for the global
 * settings root, which keeps everything in its own folder.
 */
export function projectStorageMoved(props: { root: string }): boolean {
  return projectDataDirectory(props) !== join(resolve(props.root), '.agent-center')
}

/** A feature agent's chat attachments: local, so they never reach the committed feature folder. */
export function featureAttachmentsDirectory(props: {
  root: string
  featureId: string
}): string {
  return join(
    projectDataDirectory({ root: props.root }),
    'features',
    props.featureId,
    'attachments',
  )
}

/** A project's private settings (model defaults, provider source, main preview) in its app data folder. */
export function projectSettingsRoot(props: {
  root: string
  userDataDirectory?: string
  projectsFile?: string
}): string {
  return join(projectDataDirectory({ ...props, legacy: false }), 'settings')
}
