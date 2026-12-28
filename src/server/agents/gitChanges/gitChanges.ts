import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { devNull } from 'node:os'
import { basename, dirname, isAbsolute, relative } from 'node:path'

import { runGit } from '../../../core/git/runGit/runGit'
import type { ProviderActivity } from '../../../schemas/providerEvent.schema'

/**
 * Agent Center writes its own records while an agent works: anything left in a
 * legacy `.agent-center/` folder, and each feature's committed `state.json` and
 * `merge-reviews.json`. Those are not the agent's edits, so the per-turn
 * summary leaves them out.
 */
const agentCenterStatePathspecs = [
  ':(exclude,glob)**/.agent-center/**',
  ':(exclude,glob)**/features/*/state.json',
  ':(exclude,glob)**/features/*/merge-reviews.json',
]

export type GitChange = {
  path: string
  kind?: string
  diff?: string
}

function parseChanges(output: string): GitChange[] {
  const changes: GitChange[] = []
  for (const chunk of output.split(/^diff --git /m).slice(1)) {
    const added = /^\+\+\+ b\/(.+)$/m.exec(chunk)?.[1]
    const removed = /^--- a\/(.+)$/m.exec(chunk)?.[1]
    const path = added ?? removed
    if (!path) continue
    changes.push({
      path,
      kind: chunk.includes('new file mode')
        ? 'A'
        : chunk.includes('deleted file mode')
          ? 'D'
          : 'M',
      diff: `diff --git ${chunk}`,
    })
    if (changes.length >= 25) break
  }
  return changes
}

/** Resolve the commit a turn started from so committed work is included. */
export async function readGitRevision(props: { root: string }): Promise<string | null> {
  const result = await runGit({ root: props.root, args: ['rev-parse', 'HEAD'] })
  return (result.ok && result.stdout) || null
}

const diffBuffer = 4 * 1024 * 1024

/** `git diff --no-index` exits 1 when the files differ, so its output is read whatever the status. */
async function diffNewFile(props: {
  root: string
  path: string
  unified?: boolean
}): Promise<string> {
  const result = await runGit({
    root: props.root,
    args: [
      'diff',
      '--no-index',
      '--no-color',
      '--no-ext-diff',
      ...(props.unified ? ['--unified=3'] : []),
      devNull,
      props.path,
    ],
    trim: false,
    maxBuffer: diffBuffer,
  })
  return result.stdout
}

async function readUntrackedChanges(root: string): Promise<GitChange[]> {
  const listed = await runGit({
    root,
    args: [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      '.',
      ...agentCenterStatePathspecs,
    ],
    maxBuffer: diffBuffer,
  })
  if (!listed.ok) return []
  const changes: GitChange[] = []
  for (const path of listed.stdout.split('\0').filter(Boolean).slice(0, 25)) {
    const diff = await diffNewFile({ root, path, unified: true })
    if (!diff) continue
    changes.push({ path, kind: 'A', diff })
  }
  return changes
}

/** Read the tracked changes an agent left behind, optionally since a revision. */
export async function readGitChanges(props: {
  root: string
  revision?: string
}): Promise<GitChange[]> {
  const result = await runGit({
    root: props.root,
    args: [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--unified=3',
      props.revision ?? 'HEAD',
      '--',
      '.',
      ...agentCenterStatePathspecs,
    ],
    trim: false,
    maxBuffer: diffBuffer,
  })
  if (!result.ok) return []
  return [...parseChanges(result.stdout), ...(await readUntrackedChanges(props.root))]
}

const fileEditTools = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

/** Absolute paths the agent's file-edit tools touched outside the conversation root. */
export function outsideEditedPaths(props: {
  root: string
  activities: ProviderActivity[]
}): string[] {
  const paths = new Set<string>()
  for (const activity of props.activities) {
    if (activity.kind !== 'activity' || activity.type !== 'mcpToolCall') continue
    if (!activity.tool || !fileEditTools.has(activity.tool)) continue
    if (activity.status === 'failed') continue
    const args = activity.arguments as Record<string, unknown> | undefined
    const path = args?.file_path ?? args?.notebook_path
    if (typeof path !== 'string' || !isAbsolute(path)) continue
    const inside = relative(props.root, path)
    if (inside && !inside.startsWith('..') && !isAbsolute(inside)) continue
    paths.add(path)
  }
  return [...paths].slice(0, 25)
}

/**
 * Diff files edited in other repositories. They have no per-turn baseline, so
 * each diff is against that repository's HEAD. Paths are labelled with the
 * repository name because they do not belong to the conversation root.
 */
async function readOutsideChanges(paths: string[]): Promise<GitChange[]> {
  const changes: GitChange[] = []
  for (const path of paths) {
    const topLevel = await runGit({
      root: dirname(path),
      args: ['rev-parse', '--show-toplevel'],
    })
    const repo = topLevel.ok ? topLevel.stdout : ''
    if (!repo) continue
    // git reports the resolved top level (for example /private/var on macOS).
    const resolved = await realpath(path).catch(() => path)
    const label = `${basename(repo)}/${relative(repo, resolved)}`
    const relabel = (change: GitChange): GitChange => ({
      ...change,
      path: label,
    })
    const tracked = await runGit({
      root: repo,
      args: ['diff', '--no-color', '--no-ext-diff', '--unified=3', 'HEAD', '--', path],
      trim: false,
      maxBuffer: diffBuffer,
    })
    if (!tracked.ok) continue
    const trackedChanges = parseChanges(tracked.stdout)
    if (trackedChanges.length > 0) {
      changes.push(...trackedChanges.map(relabel))
      continue
    }
    const untracked = await runGit({
      root: repo,
      args: ['ls-files', '--others', '--exclude-standard', '--', path],
    })
    if (!untracked.ok || !untracked.stdout) continue
    const diff = await diffNewFile({ root: repo, path })
    if (diff) changes.push({ path: label, kind: 'A', diff })
  }
  return changes
}

/** Append the authoritative per-turn working-tree summary for the response card. */
export async function appendWorkingTreeChanges(props: {
  root: string
  activities: ProviderActivity[]
  baseline?: GitChange[]
  revision?: string
}): Promise<void> {
  const baseline = new Map(
    (props.baseline ?? []).map((change) => [change.path, change.diff]),
  )
  const changes = (
    await readGitChanges({
      root: props.root,
      ...(props.revision ? { revision: props.revision } : {}),
    })
  ).filter((change) => baseline.get(change.path) !== change.diff)
  // Edits the agent made in another repository (for example Agent Center itself
  // from a project's assistant) never appear in the root's git diff.
  changes.push(
    ...(await readOutsideChanges(
      outsideEditedPaths({ root: props.root, activities: props.activities }),
    )),
  )
  if (changes.length === 0) return
  // A provider may report partial file-change items (and may not report any at
  // all). Replace them with the git summary so every model uses the same card.
  for (let index = props.activities.length - 1; index >= 0; index -= 1) {
    const activity = props.activities[index]
    if (activity?.kind === 'activity' && activity.type === 'fileChange')
      props.activities.splice(index, 1)
  }
  props.activities.push({
    kind: 'activity',
    id: `git-changes-${randomUUID()}`,
    type: 'fileChange',
    status: 'completed',
    changes,
  })
}

/** The file changes the turn's summary card shows, read from its activities. */
export function turnFileChanges(activities: ProviderActivity[]): GitChange[] {
  return activities.flatMap((activity) =>
    activity.kind === 'activity' && activity.type === 'fileChange'
      ? (activity.changes ?? []).filter((change) => Boolean(change.path))
      : [],
  )
}

/**
 * Drop the turn's file-change activities once its final message stores them,
 * so the live view does not show the same card twice.
 */
export function dropFileChangeActivities(activities: ProviderActivity[]): void {
  for (let index = activities.length - 1; index >= 0; index -= 1) {
    const activity = activities[index]
    if (activity?.kind === 'activity' && activity.type === 'fileChange')
      activities.splice(index, 1)
  }
}
