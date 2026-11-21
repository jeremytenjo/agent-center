import { spawnSync } from 'node:child_process'

import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'

type MergeGate = { status: 'merged' | 'unmerged' | 'unknown'; reason: string }

function git(props: { root: string; args: string[] }): {
  ok: boolean
  output: string
  status: number | null
} {
  const result = spawnSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  })
  return {
    ok: !result.error && result.status === 0,
    output: (result.stdout ?? '').trim(),
    status: result.status,
  }
}

function writablePaths(props: { task: FeatureDefinition['tasks'][number] }): string[] {
  return props.task.files
    .filter((file) => file.operation !== 'reuse')
    .map((file) => file.path)
}

function safePaths(props: { paths: string[] }): boolean {
  return (
    props.paths.length > 0 &&
    props.paths.every(
      (path) =>
        path.length > 0 &&
        !path.startsWith('/') &&
        !path.split(/[\\/]/).includes('..') &&
        !path.startsWith(':'),
    )
  )
}

/** True when the path is inside a git worktree, so verification can record a revision. */
export function isGitWorktree(props: { root: string }): boolean {
  const result = git({ root: props.root, args: ['rev-parse', '--is-inside-work-tree'] })
  return result.ok && result.output === 'true'
}

/** Capture only a committed, clean snapshot of the exact task files being verified. */
export function captureVerifiedRevision(props: {
  root: string
  task: FeatureDefinition['tasks'][number]
  baseRevision?: string
}): { revision?: string } {
  const paths = writablePaths({ task: props.task })
  if (!safePaths({ paths })) return {}
  const status = git({
    root: props.root,
    args: ['status', '--porcelain', '--untracked-files=all', '--', ...paths],
  })
  if (!status.ok || status.output) return {}
  const head = git({ root: props.root, args: ['rev-parse', '--verify', 'HEAD^{commit}'] })
  if (!head.ok || !/^[0-9a-f]{40,64}$/.test(head.output)) return {}
  if (
    !props.baseRevision ||
    !/^[0-9a-f]{40,64}$/.test(props.baseRevision) ||
    props.baseRevision === head.output
  )
    return {}
  if (
    !git({
      root: props.root,
      args: ['merge-base', '--is-ancestor', props.baseRevision, head.output],
    }).ok
  )
    return {}
  if (
    git({
      root: props.root,
      args: ['diff', '--quiet', props.baseRevision, head.output, '--', ...paths],
    }).status !== 1
  )
    return {}
  if (
    !paths.every(
      (path) =>
        git({ root: props.root, args: ['cat-file', '-e', `${head.output}:${path}`] }).ok,
    )
  )
    return {}
  return { revision: head.output }
}

/** Unknown evidence never counts as a merge; no fetch or repository mutation occurs. */
export function inspectMergeGate(props: {
  root: string
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}): MergeGate {
  if (props.feature.tasks.length === 0)
    return { status: 'unknown', reason: 'No verified tasks have merge evidence.' }
  const main = git({
    root: props.root,
    args: ['rev-parse', '--verify', 'refs/heads/main^{commit}'],
  })
  if (!main.ok)
    return {
      status: 'unknown',
      reason:
        'Local main is unavailable. Update or create the local main branch and retry.',
    }
  const failure = props.feature.tasks
    .map((task): MergeGate | undefined => {
      const current = props.state.tasks[task.id]
      if (
        !current ||
        current.status !== 'verified' ||
        current.planVersion !== props.planVersion
      )
        return {
          status: 'unknown',
          reason: `${task.id} is not verified for the current plan.`,
        }
      if (
        !current.verifiedRevision ||
        !/^[0-9a-f]{40,64}$/.test(current.verifiedRevision)
      )
        return {
          status: 'unknown',
          reason: `${task.id} has no committed verification revision. Commit its work and verify it again.`,
        }
      const paths = writablePaths({ task })
      if (!safePaths({ paths }))
        return {
          status: 'unknown',
          reason: `${task.id} has no safe implementation paths to check.`,
        }
      const status = git({
        root: props.root,
        args: ['status', '--porcelain', '--untracked-files=all', '--', ...paths],
      })
      if (!status.ok)
        return {
          status: 'unknown',
          reason: `Could not inspect ${task.id} working files.`,
        }
      if (status.output)
        return {
          status: 'unknown',
          reason: `${task.id} has uncommitted changes. Commit and verify them before completing the feature.`,
        }
      const revision = git({
        root: props.root,
        args: ['rev-parse', '--verify', `${current.verifiedRevision}^{commit}`],
      })
      if (!revision.ok)
        return {
          status: 'unknown',
          reason: `${task.id} verification revision is unavailable.`,
        }
      const ancestor = git({
        root: props.root,
        args: ['merge-base', '--is-ancestor', current.verifiedRevision, main.output],
      })
      if (!ancestor.ok)
        return ancestor.status === 1
          ? {
              status: 'unmerged',
              reason: `${task.id} verified revision has not been merged into local main.`,
            }
          : {
              status: 'unknown',
              reason: `Could not determine whether ${task.id} is merged into main.`,
            }
      const diff = git({
        root: props.root,
        args: ['diff', '--quiet', current.verifiedRevision, main.output, '--', ...paths],
      })
      if (!diff.ok)
        return {
          status: 'unknown',
          reason: `${task.id} files on main differ from the verified revision. Review and verify the merged implementation.`,
        }
      return undefined
    })
    .find((result) => result !== undefined)
  return (
    failure ?? {
      status: 'merged',
      reason: 'All verified implementation revisions are on local main.',
    }
  )
}
