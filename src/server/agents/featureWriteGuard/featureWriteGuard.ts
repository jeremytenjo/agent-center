import { mkdir, readFile, readdir, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import { resolveFeaturesRoot } from '../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

// Feature definitions and execution state belong to Feature Manager. A general
// agent run must leave the configured features tree exactly as it found it,
// including features the app created after the last commit. The guard therefore
// compares the tree against a snapshot taken before the turn instead of the
// repository baseline, so unshipped features are never mistaken for the run's
// own writes.
const relativePath = (props: { root: string; absolute: string }): string =>
  relative(props.root, props.absolute).split(sep).join('/')

// Runtime state is written by the app while a general turn runs (a feature agent
// finishing, an approval, a notification), so it cannot be attributed to the
// agent. The guard only polices authored feature files.
const isRuntimeStatePath = (path: string): boolean => path.includes('/.feature-manager/')

export type FeatureTreeSnapshot = {
  /** File contents at the start of the turn, keyed by repository-relative path. */
  files: Map<string, Buffer>
  /** Directories present at the start of the turn. */
  directories: Set<string>
}

const maxSnapshotFileBytes = 2 * 1024 * 1024

async function walk(props: {
  root: string
  directory: string
  snapshot: FeatureTreeSnapshot
}): Promise<void> {
  let entries
  try {
    entries = await readdir(props.directory, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const absolute = join(props.directory, entry.name)
    const path = relativePath({ root: props.root, absolute })
    if (entry.isDirectory()) {
      props.snapshot.directories.add(path)
      await walk({ root: props.root, directory: absolute, snapshot: props.snapshot })
      continue
    }
    if (!entry.isFile() || isRuntimeStatePath(`/${path}`)) continue
    const info = await stat(absolute).catch(() => null)
    if (!info || info.size > maxSnapshotFileBytes) continue
    props.snapshot.files.set(path, await readFile(absolute))
  }
}

/** Capture the features tree as it is before a general agent turn starts. */
export async function snapshotFeatureTree(props: {
  root: string
}): Promise<FeatureTreeSnapshot> {
  const snapshot: FeatureTreeSnapshot = { files: new Map(), directories: new Set() }
  const resolved = await resolveFeaturesRoot({ root: props.root })
  await walk({ root: resolved.root, directory: resolved.featuresRoot, snapshot })
  return snapshot
}

const diffFeatureTree = async (props: {
  root: string
  snapshot: FeatureTreeSnapshot
}) => {
  const current = await snapshotFeatureTree({ root: props.root })
  const created: string[] = []
  const modified: string[] = []
  for (const [path, contents] of current.files) {
    const before = props.snapshot.files.get(path)
    if (!before) created.push(path)
    else if (!before.equals(contents)) modified.push(path)
  }
  const deleted = [...props.snapshot.files.keys()].filter(
    (path) => !current.files.has(path),
  )
  const createdDirectories = [...current.directories].filter(
    (path) => !props.snapshot.directories.has(path),
  )
  return { created, modified, deleted, createdDirectories }
}

/** Paths under features/ this turn created, changed, or deleted. */
export async function changedFeaturePaths(props: {
  root: string
  snapshot: FeatureTreeSnapshot
}): Promise<string[]> {
  const diff = await diffFeatureTree(props)
  return [...diff.created, ...diff.modified, ...diff.deleted].sort()
}

/** Restore the features tree to the snapshot taken before the turn. */
export async function restoreFeatureTree(props: {
  root: string
  snapshot: FeatureTreeSnapshot
}): Promise<void> {
  const diff = await diffFeatureTree(props)
  for (const path of diff.created) await rm(join(props.root, path), { force: true })
  for (const path of [...diff.modified, ...diff.deleted]) {
    const contents = props.snapshot.files.get(path)
    if (!contents) continue
    const target = join(props.root, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, contents)
  }
  // Remove only directories this turn added, deepest first.
  for (const path of diff.createdDirectories.sort(
    (left, right) => right.length - left.length,
  )) {
    await rmdir(join(props.root, path)).catch(() => undefined)
  }
}
