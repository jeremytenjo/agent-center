import { execFile } from 'node:child_process'
import { access, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { linkWorkspaceDependencies } from '../../repositories/workspaceDependencies/workspaceDependencies'

const execFileAsync = promisify(execFile)

export type FeatureWorktree = {
  path: string
  branch: string
  created: boolean
  isolated: boolean
}

const runGit = async (root: string, args: string[]): Promise<string> => {
  const { stdout } = await execFileAsync('git', ['-C', root, ...args], {
    maxBuffer: 8 * 1024 * 1024,
  })
  return stdout.trim()
}

const gitWorks = (root: string, args: string[]): Promise<boolean> =>
  runGit(root, args).then(
    () => true,
    () => false,
  )

const pathExists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  )

/**
 * Agent branches live at `fm/<feature>/<agent>`, so the feature branch shares
 * that namespace one level down instead of claiming a ref git cannot store as
 * both a branch and a directory.
 */
export function featureWorktreeBranch(props: { featureId: string }): string {
  return `fm/${props.featureId}/feature`
}

export function featureWorktreePath(props: { root: string; featureId: string }): string {
  return join(
    resolve(props.root),
    '.feature-manager',
    'worktrees',
    props.featureId,
    'feature',
  )
}

/**
 * Creates (or reuses) the checkout a feature owns. Every agent on the feature
 * works in it by default, so the feature's work lives on one branch instead of
 * a branch per agent. Falls back to the repository root outside git.
 */
export async function ensureFeatureWorktree(props: {
  root: string
  featureId: string
}): Promise<FeatureWorktree> {
  const root = resolve(props.root)
  const path = featureWorktreePath({ root, featureId: props.featureId })
  const branch = featureWorktreeBranch({ featureId: props.featureId })
  const insideGit = await gitWorks(root, ['rev-parse', '--show-toplevel'])
  if (!insideGit) return { path, branch, created: false, isolated: false }
  if (await pathExists(join(path, '.git')))
    return { path, branch, created: false, isolated: true }

  await mkdir(dirname(path), { recursive: true })
  const branchExists = await gitWorks(root, [
    'show-ref',
    '--verify',
    '--quiet',
    `refs/heads/${branch}`,
  ])
  const registered = await runGit(root, ['worktree', 'list', '--porcelain'])
    .then((output) => output.split('\n').some((line) => line === `worktree ${path}`))
    .catch(() => false)
  if (registered) {
    // Registered metadata without a checkout: prune first, then recreate.
    await runGit(root, ['worktree', 'prune']).catch(() => undefined)
  }
  await runGit(
    root,
    branchExists
      ? ['worktree', 'add', path, branch]
      : ['worktree', 'add', '-b', branch, path, 'HEAD'],
  )
  await linkWorkspaceDependencies({ root, workspace: path })
  return { path, branch, created: true, isolated: true }
}

/** The feature checkout for a root, when it exists. */
export async function featureWorktreeExists(props: {
  root: string
  featureId: string
}): Promise<boolean> {
  return pathExists(join(featureWorktreePath(props), '.git'))
}
