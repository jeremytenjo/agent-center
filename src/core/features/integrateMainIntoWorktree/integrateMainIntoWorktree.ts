import { runGitSync, type GitResult } from '../../git/runGit/runGit'

export type MainIntegration = {
  integrated: boolean
  /** The revision cannot be trusted as merge-ready; do not record it. */
  blocked: boolean
  reason: string
}

function git(props: { root: string; args: string[] }): GitResult {
  return runGitSync({ ...props, maxBuffer: 1024 * 1024 })
}

/**
 * Merges local main into a worktree branch before its revision is recorded, so
 * the verified revision is already merge-ready and the guarded merge can
 * fast-forward instead of refusing a diverged main.
 *
 * It never fetches, never force-mutates, and aborts a conflicted merge. A dirty
 * checkout or a conflict is reported as blocked so verification can refuse to
 * record a revision that cannot reach main.
 */
export async function integrateMainIntoWorktree(props: {
  root: string
  worktree: string
}): Promise<MainIntegration> {
  const inside = git({
    root: props.worktree,
    args: ['rev-parse', '--is-inside-work-tree'],
  })
  if (!inside.ok || inside.stdout !== 'true')
    return {
      integrated: false,
      blocked: false,
      reason: 'The verification checkout is not a git worktree.',
    }
  const main = git({
    root: props.root,
    args: ['rev-parse', '--verify', 'refs/heads/main^{commit}'],
  })
  if (!main.ok)
    return { integrated: false, blocked: false, reason: 'Local main is unavailable.' }
  const status = git({
    root: props.worktree,
    args: ['status', '--porcelain', '--untracked-files=all'],
  })
  if (!status.ok)
    return {
      integrated: false,
      blocked: true,
      reason: 'The verification checkout status could not be read.',
    }
  if (status.stdout)
    return {
      integrated: false,
      blocked: true,
      reason:
        'The verification checkout has uncommitted changes. Commit or discard them before verifying.',
    }
  const ancestor = git({
    root: props.worktree,
    args: ['merge-base', '--is-ancestor', 'refs/heads/main', 'HEAD'],
  })
  if (ancestor.ok)
    return {
      integrated: false,
      blocked: false,
      reason: 'Local main is already included.',
    }
  if (ancestor.status !== 1)
    return {
      integrated: false,
      blocked: false,
      reason: 'The verification checkout could not be compared with local main.',
    }
  const merge = git({
    root: props.worktree,
    args: ['merge', '--no-edit', 'refs/heads/main'],
  })
  if (!merge.ok) {
    git({ root: props.worktree, args: ['merge', '--abort'] })
    return {
      integrated: false,
      blocked: true,
      reason: `Local main does not merge cleanly: ${merge.stderr || merge.stdout}`,
    }
  }
  return {
    integrated: true,
    blocked: false,
    reason: 'Integrated local main into the verification checkout.',
  }
}
