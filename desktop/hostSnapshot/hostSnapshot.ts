import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  access,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { preparePromotion } from '../../src/core/git/previewPromotion/previewPromotion'
import { runGitOrThrow } from '../../src/core/git/runGit/runGit'
import {
  runLogged,
  startUpdateLog,
  type HostUpdateSummary,
  type UpdateLogger,
} from '../hostUpdateLog/hostUpdateLog'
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
  install?: (props: { path: string; log?: UpdateLogger }) => Promise<void>
  /** Builds what the snapshot needs to start, such as the desktop bundle. */
  prepare?: (props: { path: string; log?: UpdateLogger }) => Promise<void>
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
  log?: UpdateLogger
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
      props.log?.(`Reusing dependencies from ${candidate}`)
      await execFileAsync('cp', args, { maxBuffer: 10 * 1024 * 1024 })
      return { reusedFrom: candidate }
    } catch {
      await rm(path.join(props.target, 'node_modules'), { recursive: true, force: true })
    }
  }
  props.log?.('Installing dependencies with npm ci')
  await (props.install ?? npmCi)({ path: props.target, log: props.log })
  return { reusedFrom: null }
}

async function npmCi(props: { path: string; log?: UpdateLogger }): Promise<void> {
  await runLogged({
    command: 'npm',
    args: ['ci', '--no-audit', '--no-fund'],
    cwd: props.path,
    log: props.log,
  })
}

export const projectWheelEntry = 'src/modules/projectWheel/ui/projectWheel.html'

/** Present in every checkout that has a phone build (`--mode phone`). */
export const phoneAppEntry = 'src/modules/phoneAccess/ui/public/manifest.webmanifest'

export async function buildDesktopRenderer(props: {
  path: string
  log?: UpdateLogger
}): Promise<void> {
  await runLogged({
    command: process.execPath,
    args: [
      path.join(props.path, 'node_modules/vite/bin/vite.js'),
      'build',
      '--mode',
      'desktop-renderer',
    ],
    cwd: props.path,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    log: props.log,
  })
  // The Project Wheel overlay is its own small page, loaded from a file.
  if (existsSync(path.join(props.path, projectWheelEntry)))
    await runLogged({
      command: process.execPath,
      args: [
        path.join(props.path, 'node_modules/vite/bin/vite.js'),
        'build',
        '--mode',
        'project-wheel',
      ],
      cwd: props.path,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      log: props.log,
    })
  // The phone app is served by the phone gateway, not by a project server.
  if (existsSync(path.join(props.path, phoneAppEntry)))
    await runLogged({
      command: process.execPath,
      args: [
        path.join(props.path, 'node_modules/vite/bin/vite.js'),
        'build',
        '--mode',
        'phone',
      ],
      cwd: props.path,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      log: props.log,
    })
}

export async function ensureDesktopRenderer(props: {
  path: string
  log?: UpdateLogger
}): Promise<void> {
  if (existsSync(path.join(props.path, 'desktop/.build/renderer/index.html'))) return
  const manifestFile = path.join(props.path, 'package.json')
  if (!existsSync(manifestFile)) return
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'))
  if (manifest.scripts?.['build:desktop-renderer']) {
    props.log?.('Building the renderer')
    await buildDesktopRenderer(props)
  }
}

/** Builds the desktop host and static renderer in the snapshot. */
export async function buildDesktop(props: {
  path: string
  log?: UpdateLogger
}): Promise<void> {
  const { build } = await import('esbuild')
  const browserMcpEntry = path.join(props.path, 'src/mcp/browserServer.ts')
  const handoffMcpEntry = path.join(props.path, 'src/mcp/handoffServer.ts')
  const gmailMcpEntry = path.join(props.path, 'src/mcp/gmailServer.ts')
  const hqMcpEntry = path.join(props.path, 'src/mcp/hqServer.ts')
  const projectWheelPreloadEntry = path.join(
    props.path,
    'desktop/projectWheel/projectWheelPreload.ts',
  )
  await ensureDesktopRenderer(props)
  props.log?.('Bundling the desktop host')
  await build({
    absWorkingDir: props.path,
    entryPoints: {
      main: 'desktop/main.ts',
      preload: 'desktop/preload.ts',
      notificationWorker: 'desktop/notifications/notificationWorker.ts',
      ...(existsSync(browserMcpEntry) ? { browserMcp: 'src/mcp/browserServer.ts' } : {}),
      ...(existsSync(handoffMcpEntry) ? { handoffMcp: 'src/mcp/handoffServer.ts' } : {}),
      ...(existsSync(gmailMcpEntry) ? { gmailMcp: 'src/mcp/gmailServer.ts' } : {}),
      ...(existsSync(hqMcpEntry) ? { hqMcp: 'src/mcp/hqServer.ts' } : {}),
      ...(existsSync(projectWheelPreloadEntry)
        ? { projectWheelPreload: 'desktop/projectWheel/projectWheelPreload.ts' }
        : {}),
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

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}
const inUseDirectory = (userData: string): string =>
  path.join(hostDirectory(userData), 'in-use')

/**
 * Records that this process runs from `snapshotPath`, so an update prepared
 * while it runs (from this app, Agent Center Preview or the CLI) never deletes the
 * folder under it. The record is ignored once the process is gone.
 */
export async function markSnapshotInUse(props: {
  userData: string
  snapshotPath: string
  pid?: number
}): Promise<void> {
  const pid = props.pid ?? process.pid
  await mkdir(inUseDirectory(props.userData), { recursive: true })
  await writeFile(
    path.join(inUseDirectory(props.userData), `${pid}.json`),
    `${JSON.stringify({ pid, path: props.snapshotPath })}\n`,
  )
}

/** Snapshot folders a live Agent Center process runs from. */
export async function snapshotsInUse(props: { userData: string }): Promise<Set<string>> {
  const directory = inUseDirectory(props.userData)
  const files = await readdir(directory).catch(() => [] as string[])
  const used = new Set<string>()
  for (const file of files) {
    try {
      const record = JSON.parse(await readFile(path.join(directory, file), 'utf8')) as {
        pid: number
        path: string
      }
      if (pidAlive(record.pid)) used.add(record.path)
      else await unlink(path.join(directory, file)).catch(() => undefined)
    } catch {
      await unlink(path.join(directory, file)).catch(() => undefined)
    }
  }
  return used
}

/**
 * Only one update prepares a snapshot at a time, whichever process asked for
 * it. A lock left by a process that is gone is taken over.
 */
async function withUpdateLock<T>(props: {
  userData: string
  run: () => Promise<T>
}): Promise<T> {
  await mkdir(hostDirectory(props.userData), { recursive: true })
  const lock = path.join(hostDirectory(props.userData), 'update.lock')
  for (let attempt = 0; ; attempt++) {
    try {
      await writeFile(lock, String(process.pid), { flag: 'wx' })
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || attempt > 0) throw error
      const owner = Number(await readFile(lock, 'utf8').catch(() => ''))
      if (Number.isInteger(owner) && owner > 0 && pidAlive(owner))
        throw new Error('An Agent Center update is already being prepared.')
      await unlink(lock).catch(() => undefined)
    }
  }
  try {
    return await props.run()
  } finally {
    await unlink(lock).catch(() => undefined)
  }
}

/** Whether an update is being prepared right now, by any process. */
export async function updateInProgress(props: { userData: string }): Promise<boolean> {
  const owner = Number(
    await readFile(path.join(hostDirectory(props.userData), 'update.lock'), 'utf8').catch(
      () => '',
    ),
  )
  return Number.isInteger(owner) && owner > 0 && pidAlive(owner)
}

/**
 * Removes snapshot folders that are neither current, previous nor in use, such
 * as one a running app kept alive through earlier updates.
 */
async function pruneSnapshots(props: {
  repo: string
  userData: string
  keep: (string | undefined)[]
}): Promise<void> {
  const used = await snapshotsInUse(props)
  const keep = new Set(props.keep.filter(Boolean))
  const entries = await readdir(hostDirectory(props.userData)).catch(() => [] as string[])
  for (const entry of entries) {
    if (!/^[0-9a-f]{12}$/.test(entry)) continue
    const folder = path.join(hostDirectory(props.userData), entry)
    if (keep.has(folder) || used.has(folder)) continue
    await removeSnapshot({
      repo: props.repo,
      snapshot: { commit: entry, path: folder, createdAt: '' },
    })
  }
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
 * the previous one and older snapshots are removed, except one a running app
 * still uses. Running apps keep their snapshot until they restart. Refuses
 * while `busy` reports a reason, or while another update is being prepared.
 */
export async function updateHostSnapshot(
  props: {
    repo: string
    userData: string
    ref?: string
    promotion?: unknown
    busy?: () => Promise<string | null>
    /** Also receives each line of the update's log, as the terminal does. */
    onLog?: UpdateLogger
  } & Hooks,
): Promise<HostState> {
  const reason = await props.busy?.()
  if (reason) throw new Error(reason)
  return withUpdateLock({
    userData: props.userData,
    run: async () => {
      // Inside the lock, so a refused second update never clears this log.
      const { log, describe, finish } = startUpdateLog({
        userData: props.userData,
        mirror: props.onLog,
      })
      try {
        const plan =
          props.promotion === undefined
            ? undefined
            : await preparePromotion({ repo: props.repo, request: props.promotion })
        const state = await prepareSnapshot({
          ...props,
          ref: plan?.commit ?? props.ref,
          beforePublish: plan?.apply,
          log,
          describe,
        })
        finish({
          ok: true,
          message: `Agent Center ${state.current?.commit.slice(0, 7) ?? ''} is ready.`,
        })
        return state
      } catch (error) {
        finish({
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
    },
  })
}

async function prepareSnapshot(
  props: {
    repo: string
    userData: string
    ref?: string
    log: UpdateLogger
    beforePublish?: () => Promise<void>
    describe?: (summary: HostUpdateSummary) => void
  } & Hooks,
): Promise<HostState> {
  const status = await hostStatus(props)
  if (!status.latestCommit)
    throw new Error(`There is no local ${status.ref} branch to run Agent Center from.`)
  if (!status.updateAvailable && status.current && (await exists(status.current.path))) {
    props.log(`Agent Center already runs ${status.current.commit.slice(0, 7)}.`)
    return { current: status.current, previous: status.previous }
  }
  const commit = status.latestCommit
  props.describe?.(
    await updateSummary({
      repo: props.repo,
      from: status.current?.commit ?? null,
      to: commit,
    }),
  )
  props.log(
    `Building Agent Center from ${status.ref} at ${commit.slice(0, 7)}` +
      (status.current ? ` (was ${status.current.commit.slice(0, 7)})` : ''),
  )
  const target = path.join(hostDirectory(props.userData), commit.slice(0, 12))
  if (await exists(target)) {
    if ((await snapshotsInUse(props)).has(target))
      throw new Error(
        'Agent Center is still running from this version; restart it first.',
      )
    const stale: HostSnapshot = { commit, path: target, createdAt: '' }
    await removeSnapshot({ repo: props.repo, snapshot: stale })
  }
  await mkdir(hostDirectory(props.userData), { recursive: true })
  props.log(`Checking out ${commit.slice(0, 7)} into ${target}`)
  await git({ repo: props.repo, args: ['worktree', 'add', '--detach', target, commit] })
  try {
    await installDependencies({
      target,
      candidates: [status.current?.path, props.repo].filter(Boolean) as string[],
      install: props.install,
      log: props.log,
    })
    await (props.prepare ?? buildDesktop)({ path: target, log: props.log })
    await props.beforePublish?.()
  } catch (error) {
    props.log('Removing the unfinished snapshot')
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
  props.log('Removing old snapshots')
  await pruneSnapshots({
    repo: props.repo,
    userData: props.userData,
    keep: [next.current?.path, next.previous?.path],
  })
  return next
}

const summaryLimit = 30

/**
 * The commits an update brings in, newest first: those after the running
 * snapshot, or the latest few for a first build. Never fails the update.
 */
export async function updateSummary(props: {
  repo: string
  from: string | null
  to: string
}): Promise<HostUpdateSummary> {
  const range = props.from ? `${props.from}..${props.to}` : props.to
  try {
    const [log, count] = await Promise.all([
      git({
        repo: props.repo,
        args: ['log', `--max-count=${summaryLimit}`, '--format=%h%x09%s', range],
      }),
      props.from
        ? git({ repo: props.repo, args: ['rev-list', '--count', range] })
        : Promise.resolve(''),
    ])
    const changes = log
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [commit = '', ...subject] = line.split('\t')
        return { commit, subject: subject.join('\t') }
      })
    return {
      from: props.from,
      to: props.to,
      changes,
      total: Number(count) || changes.length,
    }
  } catch {
    return { from: props.from, to: props.to, changes: [], total: 0 }
  }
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
  // `promote` is what Agent Center Preview calls it: Agent Center picks the new
  // snapshot up and restarts into it once no agent is running.
  const run =
    command === 'update' || command === 'promote'
      ? updateHostSnapshot({ repo, userData, onLog: (line) => console.error(line) })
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
