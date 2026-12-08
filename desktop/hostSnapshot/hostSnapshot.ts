import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { runGitOrThrow } from '../../src/core/git/runGit/runGit'
import { resolveUserDataDirectory } from '../../src/core/storage/resolveUserDataDirectory/resolveUserDataDirectory'

const execFileAsync = promisify(execFile)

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
/** Electron exits with this code to ask desktop/start.ts to start it again from the current snapshot. */
export const hostRestartExitCode = 75
/**
 * Electron exits with this code to ask desktop/start.ts to start it again in
 * the same mode: from source stays from source, a snapshot runs the current one.
 */
export const hostReloadExitCode = 76

type Hooks = {
  /** Installs dependencies when no snapshot or checkout has a matching lock file. */
  install?: (props: { path: string }) => Promise<void>
  /** Builds what the snapshot needs to start, such as the desktop bundle. */
  prepare?: (props: { path: string }) => Promise<void>
}

/** Electron's default user data folder for this app, as `app.getPath('userData')` reports it. */
export function defaultUserData(): string {
  return resolveUserDataDirectory({}).userDataDirectory
}

const hostDirectory = (userData: string): string => path.join(userData, 'host')
const stateFile = (userData: string): string =>
  path.join(hostDirectory(userData), 'host.json')
const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  )

async function git(props: { repo: string; args: string[] }): Promise<string> {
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

async function writeHostState(props: {
  userData: string
  state: HostState
}): Promise<void> {
  await mkdir(hostDirectory(props.userData), { recursive: true })
  const file = stateFile(props.userData)
  const temp = `${file}.${randomUUID()}.tmp`
  await writeFile(temp, `${JSON.stringify(props.state, null, 2)}\n`)
  await rename(temp, file)
}

/** The snapshot the host should start from, when it is present and installed. */
export async function resolveHostSnapshot(props: {
  userData: string
}): Promise<HostSnapshot | null> {
  const { current } = await readHostState(props)
  if (!current) return null
  return (await exists(path.join(current.path, 'node_modules'))) ? current : null
}

export async function hostStatus(props: {
  repo: string
  userData: string
  ref?: string
}): Promise<HostStatus> {
  const ref = props.ref ?? 'main'
  const state = await readHostState(props)
  const latestCommit = await git({
    repo: props.repo,
    args: ['rev-parse', '--verify', `${ref}^{commit}`],
  }).catch(() => null)
  let behind = 0
  if (latestCommit && state.current && latestCommit !== state.current.commit)
    behind = Number(
      await git({
        repo: props.repo,
        args: ['rev-list', '--count', `${state.current.commit}..${latestCommit}`],
      }).catch(() => '0'),
    )
  return {
    ...state,
    ref,
    latestCommit,
    behind,
    updateAvailable: Boolean(latestCommit && latestCommit !== state.current?.commit),
  }
}

async function sameLock(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all(
    [a, b].map((dir) =>
      readFile(path.join(dir, 'package-lock.json'), 'utf8').catch(() => null),
    ),
  )
  return left !== null && left === right
}

/**
 * Gives `target` a node_modules: a copy-on-write clone from the first candidate
 * whose package-lock.json matches, else a clean `npm ci`.
 */
export async function installDependencies(props: {
  target: string
  candidates: string[]
  install?: Hooks['install']
}): Promise<{ reusedFrom: string | null }> {
  for (const candidate of props.candidates) {
    if (!(await exists(path.join(candidate, 'node_modules')))) continue
    if (!(await sameLock(candidate, props.target))) continue
    const args =
      process.platform === 'darwin'
        ? [
            '-cR',
            path.join(candidate, 'node_modules'),
            path.join(props.target, 'node_modules'),
          ]
        : [
            '-a',
            '--reflink=auto',
            path.join(candidate, 'node_modules'),
            path.join(props.target, 'node_modules'),
          ]
    try {
      await execFileAsync('cp', args, { maxBuffer: 10 * 1024 * 1024 })
      return { reusedFrom: candidate }
    } catch {
      await rm(path.join(props.target, 'node_modules'), { recursive: true, force: true })
    }
  }
  await (props.install ?? npmCi)({ path: props.target })
  return { reusedFrom: null }
}

async function npmCi(props: { path: string }): Promise<void> {
  await execFileAsync('npm', ['ci', '--no-audit', '--no-fund'], {
    cwd: props.path,
    maxBuffer: 50 * 1024 * 1024,
  })
}

export async function buildDesktopRenderer(props: { path: string }): Promise<void> {
  await execFileAsync(
    process.execPath,
    [
      path.join(props.path, 'node_modules/vite/bin/vite.js'),
      'build',
      '--mode',
      'desktop-renderer',
    ],
    {
      cwd: props.path,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      maxBuffer: 10 * 1024 * 1024,
    },
  )
}

export async function ensureDesktopRenderer(props: { path: string }): Promise<void> {
  if (existsSync(path.join(props.path, 'desktop/.build/renderer/index.html'))) return
  const manifestFile = path.join(props.path, 'package.json')
  if (!existsSync(manifestFile)) return
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'))
  if (manifest.scripts?.['build:desktop-renderer'])
    await buildDesktopRenderer({ path: props.path })
}

/** Builds the desktop host and static renderer in the snapshot. */
export async function buildDesktop(props: { path: string }): Promise<void> {
  const { build } = await import('esbuild')
  const browserMcpEntry = path.join(props.path, 'src/mcp/browserServer.ts')
  const handoffMcpEntry = path.join(props.path, 'src/mcp/handoffServer.ts')
  await ensureDesktopRenderer({ path: props.path })
  await build({
    absWorkingDir: props.path,
    entryPoints: {
      main: 'desktop/main.ts',
      preload: 'desktop/preload.ts',
      notificationWorker: 'desktop/notifications/notificationWorker.ts',
      ...(existsSync(browserMcpEntry) ? { browserMcp: 'src/mcp/browserServer.ts' } : {}),
      ...(existsSync(handoffMcpEntry) ? { handoffMcp: 'src/mcp/handoffServer.ts' } : {}),
    },
    outdir: 'desktop/.build',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    // main.ts bundles this module, which loads esbuild lazily; bundling esbuild
    // itself breaks its binary lookup at runtime.
    external: ['electron', 'esbuild'],
    logLevel: 'silent',
  })
}

async function removeSnapshot(props: {
  repo: string
  snapshot: HostSnapshot
}): Promise<void> {
  await git({
    repo: props.repo,
    args: ['worktree', 'remove', '--force', props.snapshot.path],
  }).catch(() => undefined)
  await rm(props.snapshot.path, { recursive: true, force: true })
  await git({ repo: props.repo, args: ['worktree', 'prune'] }).catch(() => undefined)
}

/**
 * Pins the host to the latest commit of `ref`. The current snapshot becomes
 * the previous one and any older snapshot is removed. Refuses while `busy`
 * reports a reason, such as an agent that is still running.
 */
export async function updateHostSnapshot(
  props: {
    repo: string
    userData: string
    ref?: string
    busy?: () => Promise<string | null>
  } & Hooks,
): Promise<HostState> {
  const reason = await props.busy?.()
  if (reason) throw new Error(reason)
  const status = await hostStatus(props)
  if (!status.latestCommit)
    throw new Error(`There is no local ${status.ref} branch to run Agent Center from.`)
  if (!status.updateAvailable && status.current && (await exists(status.current.path)))
    return { current: status.current, previous: status.previous }
  const commit = status.latestCommit
  const target = path.join(hostDirectory(props.userData), commit.slice(0, 12))
  if (await exists(target)) {
    const stale: HostSnapshot = { commit, path: target, createdAt: '' }
    await removeSnapshot({ repo: props.repo, snapshot: stale })
  }
  await mkdir(hostDirectory(props.userData), { recursive: true })
  await git({ repo: props.repo, args: ['worktree', 'add', '--detach', target, commit] })
  try {
    await installDependencies({
      target,
      candidates: [status.current?.path, props.repo].filter(Boolean) as string[],
      install: props.install,
    })
    await (props.prepare ?? buildDesktop)({ path: target })
  } catch (error) {
    await removeSnapshot({
      repo: props.repo,
      snapshot: { commit, path: target, createdAt: '' },
    })
    throw error
  }
  const next: HostState = {
    current: { commit, path: target, createdAt: new Date().toISOString() },
    previous: status.current,
  }
  await writeHostState({ userData: props.userData, state: next })
  if (status.previous && status.previous.path !== target)
    await removeSnapshot({ repo: props.repo, snapshot: status.previous })
  return next
}

/** Swaps the current snapshot with the previous one. */
export async function rollbackHostSnapshot(props: {
  userData: string
  busy?: () => Promise<string | null>
}): Promise<HostState> {
  const reason = await props.busy?.()
  if (reason) throw new Error(reason)
  const state = await readHostState(props)
  if (!state.previous || !(await exists(state.previous.path)))
    throw new Error('There is no earlier Agent Center version to roll back to.')
  const next: HostState = { current: state.previous, previous: state.current }
  await writeHostState({ userData: props.userData, state: next })
  return next
}

if (process.argv[1]?.endsWith(path.join('hostSnapshot', 'hostSnapshot.ts'))) {
  const repo = path.resolve(path.dirname(process.argv[1]), '..', '..')
  const userData = defaultUserData()
  const command = process.argv[2] ?? 'status'
  const run =
    command === 'update'
      ? updateHostSnapshot({ repo, userData })
      : command === 'rollback'
        ? rollbackHostSnapshot({ userData })
        : hostStatus({ repo, userData })
  run.then(
    (value) => console.log(JSON.stringify(value, null, 2)),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    },
  )
}
