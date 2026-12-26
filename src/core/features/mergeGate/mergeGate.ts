import { isTaskCurrent } from '../../tasks/taskScopeVersion/taskScopeVersion'
import { runGit, runGitSync, type GitResult } from '../../git/runGit/runGit'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'

type MergeGate = { status: 'merged' | 'unmerged' | 'unknown'; reason: string }

/** Read-only checks: never take git's optional index lock. */
function git(props: { root: string; args: string[] }): GitResult {
  return runGitSync({
    ...props,
    maxBuffer: 1024 * 1024,
    env: { GIT_OPTIONAL_LOCKS: '0' },
  })
}

/**
 * Async form for the merge gate. Feature lists poll it, so it must not block
 * the server's event loop, and features can be inspected in parallel.
 */
function gitAsync(props: { root: string; args: string[] }): Promise<GitResult> {
  return runGit({
    ...props,
    maxBuffer: 1024 * 1024,
    env: { GIT_OPTIONAL_LOCKS: '0' },
  })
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
  return result.ok && result.stdout === 'true'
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
  if (!status.ok || status.stdout) return {}
  const head = git({ root: props.root, args: ['rev-parse', '--verify', 'HEAD^{commit}'] })
  if (!head.ok || !/^[0-9a-f]{40,64}$/.test(head.stdout)) return {}
  if (
    !props.baseRevision ||
    !/^[0-9a-f]{40,64}$/.test(props.baseRevision) ||
    props.baseRevision === head.stdout
  )
    return {}
  if (
    !git({
      root: props.root,
      args: ['merge-base', '--is-ancestor', props.baseRevision, head.stdout],
    }).ok
  )
    return {}
  if (
    git({
      root: props.root,
      args: ['diff', '--quiet', props.baseRevision, head.stdout, '--', ...paths],
    }).status !== 1
  )
    return {}
  if (
    !paths.every(
      (path) =>
        git({ root: props.root, args: ['cat-file', '-e', `${head.stdout}:${path}`] }).ok,
    )
  )
    return {}
  return { revision: head.stdout }
}

/**
 * Unknown evidence never counts as a merge; no fetch or repository mutation occurs.
 * Tasks are checked in order and the first failure is returned without running
 * git for the remaining tasks.
 */
export async function inspectMergeGate(props: {
  root: string
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}): Promise<MergeGate> {
  if (props.feature.tasks.length === 0)
    return { status: 'unknown', reason: 'No verified tasks have merge evidence.' }
  const main = await gitAsync({
    root: props.root,
    args: ['rev-parse', '--verify', 'refs/heads/main^{commit}'],
  })
  if (!main.ok)
    return {
      status: 'unknown',
      reason:
        'Local main is unavailable. Update or create the local main branch and retry.',
    }
  for (const task of props.feature.tasks) {
    const current = props.state.tasks[task.id]
    if (
      !current ||
      current.status !== 'verified' ||
      !isTaskCurrent({
        feature: props.feature,
        taskId: task.id,
        taskState: current,
        planVersion: props.planVersion,
      })
    )
      return {
        status: 'unknown',
        reason: `${task.id} is not verified for the current plan.`,
      }
    if (!current.verifiedRevision || !/^[0-9a-f]{40,64}$/.test(current.verifiedRevision))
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
    // The four checks are independent, so start them together; results are
    // still judged in order so the reported reason does not change.
    const [status, revision, ancestor, diff] = await Promise.all([
      gitAsync({
        root: props.root,
        args: ['status', '--porcelain', '--untracked-files=all', '--', ...paths],
      }),
      gitAsync({
        root: props.root,
        args: ['rev-parse', '--verify', `${current.verifiedRevision}^{commit}`],
      }),
      gitAsync({
        root: props.root,
        args: ['merge-base', '--is-ancestor', current.verifiedRevision, main.stdout],
      }),
      gitAsync({
        root: props.root,
        args: ['diff', '--quiet', current.verifiedRevision, main.stdout, '--', ...paths],
      }),
    ])
    if (!status.ok)
      return {
        status: 'unknown',
        reason: `Could not inspect ${task.id} working files.`,
      }
    if (status.stdout)
      return {
        status: 'unknown',
        reason: `${task.id} has uncommitted changes. Commit and verify them before completing the feature.`,
      }
    if (!revision.ok)
      return {
        status: 'unknown',
        reason: `${task.id} verification revision is unavailable.`,
      }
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
    if (!diff.ok)
      return {
        status: 'unknown',
        reason: `${task.id} files on main differ from the verified revision. Review and verify the merged implementation.`,
      }
  }
  return {
    status: 'merged',
    reason: 'All verified implementation revisions are on local main.',
  }
}
