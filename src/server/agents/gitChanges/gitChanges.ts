import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { devNull } from 'node:os'
import { promisify } from 'node:util'

import type { ProviderActivity } from '../../../schemas/providerEvent.schema'

const run = promisify(execFile)

/**
 * Agent Center writes its own state (conversations, runtime records, feature
 * state) under `.agent-center/` while an agent works. Those are not the agent's
 * edits, so the per-turn summary leaves them out.
 */
const agentCenterStatePathspec = ':(exclude,glob)**/.agent-center/**'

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
  try {
    const { stdout } = await run('git', ['-C', props.root, 'rev-parse', 'HEAD'])
    return stdout.trim() || null
  } catch {
    return null
  }
}

async function readUntrackedChanges(root: string): Promise<GitChange[]> {
  try {
    const { stdout } = await run(
      'git',
      [
        '-C',
        root,
        'ls-files',
        '--others',
        '--exclude-standard',
        '-z',
        '--',
        '.',
        agentCenterStatePathspec,
      ],
      { maxBuffer: 4 * 1024 * 1024 },
    )
    const changes: GitChange[] = []
    for (const path of stdout.split('\0').filter(Boolean).slice(0, 25)) {
      let diff = ''
      try {
        const result = await run(
          'git',
          [
            '-C',
            root,
            'diff',
            '--no-index',
            '--no-color',
            '--no-ext-diff',
            '--unified=3',
            devNull,
            path,
          ],
          { maxBuffer: 4 * 1024 * 1024 },
        )
        diff = result.stdout
      } catch (error) {
        diff = (error as { stdout?: string }).stdout ?? ''
      }
      if (!diff) continue
      changes.push({ path, kind: 'A', diff })
    }
    return changes
  } catch {
    return []
  }
}

/** Read the tracked changes an agent left behind, optionally since a revision. */
export async function readGitChanges(props: {
  root: string
  revision?: string
}): Promise<GitChange[]> {
  try {
    const { stdout } = await run(
      'git',
      [
        '-C',
        props.root,
        'diff',
        '--no-color',
        '--no-ext-diff',
        '--unified=3',
        props.revision ?? 'HEAD',
        '--',
        '.',
        agentCenterStatePathspec,
      ],
      { maxBuffer: 4 * 1024 * 1024 },
    )
    const tracked = parseChanges(stdout)
    return [...tracked, ...(await readUntrackedChanges(props.root))]
  } catch {
    return []
  }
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
