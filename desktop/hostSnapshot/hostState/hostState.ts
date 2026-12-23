import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import type { UpdateLogger } from '../../hostUpdateLog/hostUpdateLog'
import { resolveUserDataDirectory } from '../../../src/core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import path from 'node:path'
import { access, readFile, mkdir, writeFile, rename } from 'node:fs/promises'
import { runGitOrThrow } from '../../../src/core/git/runGit/runGit'
import { randomUUID } from 'node:crypto'

export const execFileAsync = promisify(execFile)

/**
 * The host app runs from a pinned snapshot of local main: a detached git
 * worktree with its own dependencies, outside the working checkout. Agents edit
 * the checkout and their worktrees; the host changes only when the user updates
 * it, and the previous snapshot is kept for one rollback.
 */
export type HostSnapshot = { commit: string; path: string; createdAt: string }

export type HostState = { current: HostSnapshot | null; previous: HostSnapshot | null }

export type HostStatus = HostState & {
  ref: string
  latestCommit: string | null
  behind: number
  updateAvailable: boolean
}

export type Hooks = {
  /** Installs dependencies when no snapshot or checkout has a matching lock file. */
  install?: (props: { path: string; log?: UpdateLogger }) => Promise<void>
  /** Builds what the snapshot needs to start, such as the desktop bundle. */
  prepare?: (props: { path: string; log?: UpdateLogger }) => Promise<void>
}

/** Electron's default user data folder for this app, as `app.getPath('userData')` reports it. */
export function defaultUserData(): string {
  return resolveUserDataDirectory({}).userDataDirectory
}

export const hostDirectory = (userData: string): string => path.join(userData, 'host')

const stateFile = (userData: string): string =>
  path.join(hostDirectory(userData), 'host.json')

export const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  )

export async function git(props: { repo: string; args: string[] }): Promise<string> {
  return runGitOrThrow({
    root: props.repo,
    args: props.args,
    maxBuffer: 10 * 1024 * 1024,
  })
}

export async function readHostState(props: { userData: string }): Promise<HostState> {
  try {
    const value = JSON.parse(
      await readFile(stateFile(props.userData), 'utf8'),
    ) as HostState
    return { current: value.current ?? null, previous: value.previous ?? null }
  } catch {
    return { current: null, previous: null }
  }
}

export async function writeHostState(props: {
  userData: string
  state: HostState
}): Promise<void> {
  await mkdir(hostDirectory(props.userData), { recursive: true })
  const file = stateFile(props.userData)
  const temp = `${file}.${randomUUID()}.tmp`
  await writeFile(temp, `${JSON.stringify(props.state, null, 2)}\n`)
  await rename(temp, file)
}

export async function sameLock(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all(
    [a, b].map((dir) =>
      readFile(path.join(dir, 'package-lock.json'), 'utf8').catch(() => null),
    ),
  )
  return left !== null && left === right
}
