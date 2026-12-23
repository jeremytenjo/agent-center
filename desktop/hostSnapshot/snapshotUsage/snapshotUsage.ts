import { mkdir, writeFile, readdir, readFile, unlink, rm } from 'node:fs/promises'
import path from 'node:path'
import { hostDirectory, type HostSnapshot, git } from '../hostState/hostState'

export const inUseDirectory = (userData: string): string =>
  path.join(hostDirectory(userData), 'in-use')

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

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
export async function withUpdateLock<T>(props: {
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
export async function pruneSnapshots(props: {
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

export async function removeSnapshot(props: {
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
