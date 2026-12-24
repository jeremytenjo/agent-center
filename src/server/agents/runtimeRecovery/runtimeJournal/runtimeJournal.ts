import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'

/**
 * The runtime journal: one small file per agent that records which runtime
 * process owns its current run and how the run ended, so a restarted
 * supervisor can tell an interrupted run from one another process still owns.
 */
export type Journal = {
  version: 1
  runId: string
  featureId: string
  agentId: string
  ownerPid: number
  /** `stopped` is a run the person stopped; `interrupted` is one that ended unexpectedly. */
  status: 'starting' | 'running' | 'completed' | 'failed' | 'interrupted' | 'stopped'
  startedAt: string
  updatedAt: string
  events: { type: string; at: string }[]
}

const digest = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 24)

export const journalFor = (root: string, featureId: string, agentId: string): string =>
  join(
    root,
    '.agent-center',
    'agent-runtime',
    `${digest(`${featureId}/${agentId}`)}.json`,
  )
export async function privateDirectory(props: { path: string }): Promise<void> {
  await mkdir(props.path, { recursive: true, mode: 0o700 })
  const info = await lstat(props.path)
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (process.getuid && info.uid !== process.getuid()) ||
    (info.mode & 0o077) !== 0
  )
    throw new Error('Agent runtime directory is not private or is owned by another user.')
}

async function checkJournalBoundary(props: {
  root: string
  create: boolean
}): Promise<boolean> {
  const base = join(props.root, '.agent-center')
  try {
    if (props.create) await mkdir(base, { recursive: true, mode: 0o700 })
    const info = await lstat(base)
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error(
        'Agent runtime storage must be a real directory inside the repository.',
      )
    const relativePath = relative(await realpath(props.root), await realpath(base))
    if (
      relativePath === '..' ||
      relativePath.startsWith('../') ||
      isAbsolute(relativePath)
    )
      throw new Error('Agent runtime storage is outside the repository.')
    return true
  } catch (error) {
    if (!props.create && (error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export async function readJournal(props: {
  root: string
  featureId: string
  agentId: string
}): Promise<Journal | null> {
  try {
    if (!(await checkJournalBoundary({ root: props.root, create: false }))) return null
    const directory = dirname(journalFor(props.root, props.featureId, props.agentId))
    const info = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!info) return null
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error('Agent runtime storage is not a real directory.')
    const path = journalFor(props.root, props.featureId, props.agentId)
    const journalInfo = await lstat(path)
    if (!journalInfo.isFile() || journalInfo.isSymbolicLink())
      throw new Error('Agent runtime journal is not a regular file.')
    const value = JSON.parse(await readFile(path, 'utf8')) as Journal
    if (
      value.version !== 1 ||
      value.featureId !== props.featureId ||
      value.agentId !== props.agentId ||
      !Number.isInteger(value.ownerPid) ||
      value.ownerPid <= 1 ||
      !['starting', 'running', 'completed', 'failed', 'interrupted', 'stopped'].includes(
        value.status,
      ) ||
      typeof value.runId !== 'string' ||
      !Array.isArray(value.events)
    )
      throw new Error('Invalid agent runtime journal.')
    return value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error(
      `Cannot read agent runtime journal: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}
export async function saveJournal(props: {
  root: string
  journal: Journal
}): Promise<void> {
  const path = journalFor(props.root, props.journal.featureId, props.journal.agentId)
  await checkJournalBoundary({ root: props.root, create: true })
  await privateDirectory({ path: dirname(path) })
  const temp = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, JSON.stringify(props.journal), { mode: 0o600, flag: 'wx' })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true }).catch(() => undefined)
  }
}
export const transition = (journal: Journal, status: Journal['status']): Journal => {
  const at = new Date().toISOString()
  return {
    ...journal,
    status,
    updatedAt: at,
    events: [...journal.events, { type: status, at }].slice(-1000),
  }
}
