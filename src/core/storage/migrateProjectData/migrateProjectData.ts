import { cp, lstat, mkdir, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { runGit } from '../../git/runGit/runGit'
import { STORAGE_MARKER } from '../projectDataDirectory/projectDataDirectory'

/** Leftovers nothing reads anymore: the old setup flag, copied model settings. */
const OBSOLETE = [/^setup-assistant\.json$/, /^agent-models\.json$/]

/**
 * Agent Center Preview's old staged sources. A running Preview may still use
 * them, so they stay until Preview itself, which now stages in the OS temp
 * folder, deletes them when it starts (`removeLegacyPreviewSources`).
 */
export const LEGACY_PREVIEW_SOURCES = [/^preview-/, /^electron-preview$/]

/**
 * Settings that moved into tracked files beside agent-center.config.ts or into
 * Agent Center's global settings. Their converters remove them once converted;
 * until then they stay where they are rather than becoming local data.
 */
export const CONVERTED_SETTINGS = new Set([
  'agent-types.json',
  'scheduled-agents.json',
  'scheduled-agent-setups',
  'merge-reviews.json',
  'publishing-plan.json',
  'keyboard-shortcuts.json',
])

const info = (path: string) => lstat(path).catch(() => null)

/**
 * Moves `source` to `target`, merging folders entry by entry. When both hold a
 * file, the newer one wins, so data written by an older build after a first
 * migration is not lost.
 */
export async function mergeMove(props: {
  source: string
  target: string
}): Promise<void> {
  const from = await info(props.source)
  if (!from) return
  const to = await info(props.target)
  if (!to) {
    await rename(props.source, props.target).catch(
      async (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EXDEV') throw error
        await cp(props.source, props.target, { recursive: true, verbatimSymlinks: true })
        await rm(props.source, { recursive: true, force: true })
      },
    )
    return
  }
  if (from.isDirectory() && to.isDirectory()) {
    for (const name of await readdir(props.source))
      await mergeMove({
        source: join(props.source, name),
        target: join(props.target, name),
      })
    await rmdir(props.source).catch(() => undefined)
    return
  }
  if (from.mtimeMs > to.mtimeMs) {
    await rm(props.target, { recursive: true, force: true })
    await mergeMove(props)
    return
  }
  await rm(props.source, { recursive: true, force: true })
}

/**
 * Empties a project's legacy `.agent-center/` folder: machine-local data moves
 * to the project's app data folder, obsolete leftovers are deleted, and
 * converted settings are left for their converters. The folder is removed once
 * nothing is left in it.
 */
export async function migrateLocalProjectData(props: {
  root: string
  dataDirectory: string
  /** Folders still in use (a running Preview's staged sources) that must not be deleted. */
  inUse?: string[]
}): Promise<{ moved: string[]; removed: string[]; kept: string[] }> {
  const legacy = join(props.root, '.agent-center')
  const result = { moved: [] as string[], removed: [] as string[], kept: [] as string[] }
  const folder = await info(legacy)
  if (!folder?.isDirectory()) return result
  await mkdir(props.dataDirectory, { recursive: true, mode: 0o700 })
  for (const name of await readdir(legacy)) {
    const source = join(legacy, name)
    if (props.inUse?.some((path) => resolve(path) === resolve(source))) {
      result.kept.push(name)
    } else if (LEGACY_PREVIEW_SOURCES.some((pattern) => pattern.test(name))) {
      result.kept.push(name)
    } else if (OBSOLETE.some((pattern) => pattern.test(name))) {
      await rm(source, { recursive: true, force: true })
      result.removed.push(name)
    } else if (CONVERTED_SETTINGS.has(name)) {
      result.kept.push(name)
    } else {
      await mergeMove({ source, target: join(props.dataDirectory, name) })
      result.moved.push(name)
    }
  }
  if (result.moved.includes('worktrees'))
    await repairWorktrees({
      root: props.root,
      directory: join(props.dataDirectory, 'worktrees'),
    })
  // From now on every build uses the app data folder (`projectDataDirectory`).
  await writeFile(
    join(props.dataDirectory, STORAGE_MARKER),
    `${JSON.stringify({ root: props.root, movedAt: new Date().toISOString() }, null, 2)}\n`,
    { mode: 0o600 },
  )
  if (!result.kept.length) await rmdir(legacy).catch(() => undefined)
  return result
}

/**
 * Points Git at agent worktrees after their folders moved: each checkout's
 * `.git` file and the repository's record of it name the old path until
 * `git worktree repair` rewrites both.
 */
async function repairWorktrees(props: {
  root: string
  directory: string
}): Promise<void> {
  const paths: string[] = []
  for (const group of await readdir(props.directory).catch(() => [] as string[]))
    for (const id of await readdir(join(props.directory, group)).catch(
      () => [] as string[],
    ))
      if (await info(join(props.directory, group, id, '.git')))
        paths.push(join(props.directory, group, id))
  if (paths.length)
    await runGit({
      root: props.root,
      args: ['worktree', 'repair', ...paths],
      isolateEnv: true,
    })
}

/** Deletes Agent Center Preview's old staged sources from a project's `.agent-center/` folder. */
export async function removeLegacyPreviewSources(props: { root: string }): Promise<void> {
  const legacy = join(props.root, '.agent-center')
  for (const name of await readdir(legacy).catch(() => [] as string[]))
    if (LEGACY_PREVIEW_SOURCES.some((pattern) => pattern.test(name)))
      await rm(join(legacy, name), { recursive: true, force: true })
  await rmdir(legacy).catch(() => undefined)
}
