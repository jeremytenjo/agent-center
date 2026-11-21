import { execFile } from 'node:child_process'
import { access, mkdir, readFile, symlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export type AgentWorktree = {
  path: string
  branch?: string
  created: boolean
  isolated: boolean
}

const runGit = async (root: string, args: string[]): Promise<string> => {
  const { stdout } = await execFileAsync('git', ['-C', root, ...args], {
    maxBuffer: 8 * 1024 * 1024,
  })
  return stdout.trim()
}

export function featureAgentWorktreePath(props: {
  root: string
  featureId: string
  agentId: string
}): string {
  return join(
    resolve(props.root),
    '.feature-manager',
    'worktrees',
    props.featureId,
    props.agentId,
  )
}

export function featureAgentWorktreeBranch(props: {
  featureId: string
  agentId: string
}): string {
  return `fm/${props.featureId}/${props.agentId}`
}

/**
 * A worktree checkout has no node_modules of its own. Link the canonical ones so
 * the agent can run the CLI, tests, and a build without inventing a shim.
 */
const linkDependencies = async (props: {
  root: string
  worktree: string
}): Promise<void> => {
  const directories = [
    'node_modules',
    join('integrations', 'agent-center', 'node_modules'),
  ]
  await Promise.all(
    directories.map(async (relative) => {
      const source = join(props.root, relative)
      const target = join(props.worktree, relative)
      if (
        await access(target)
          .then(() => true)
          .catch(() => false)
      )
        return
      if (
        !(await access(source)
          .then(() => true)
          .catch(() => false))
      )
        return
      await mkdir(dirname(target), { recursive: true })
      await symlink(source, target, 'dir').catch(() => undefined)
    }),
  )
}

const worktreeExists = async (path: string): Promise<boolean> =>
  access(join(path, '.git'))
    .then(() => true)
    .catch(() => false)

/**
 * Creates (or reuses) an isolated git worktree and branch for one feature agent.
 * Falls back to the repository root when the root is not a git repository.
 */
export async function ensureAgentWorktree(props: {
  root: string
  featureId: string
  agentId: string
  branch?: string
}): Promise<AgentWorktree> {
  const root = resolve(props.root)
  try {
    await runGit(root, ['rev-parse', '--show-toplevel'])
  } catch {
    return { path: root, created: false, isolated: false }
  }
  const path = featureAgentWorktreePath({
    root,
    featureId: props.featureId,
    agentId: props.agentId,
  })
  const branch =
    props.branch?.trim() ||
    featureAgentWorktreeBranch({ featureId: props.featureId, agentId: props.agentId })
  await mkdir(dirname(path), { recursive: true })
  if (await worktreeExists(path)) return { path, branch, created: false, isolated: true }
  const branchExists = await runGit(root, [
    'show-ref',
    '--verify',
    '--quiet',
    `refs/heads/${branch}`,
  ])
    .then(() => true)
    .catch(() => false)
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
  await linkDependencies({ root, worktree: path })
  return { path, branch, created: true, isolated: true }
}

export type AgentWorktreeInspection = {
  exists: boolean
  dirty: boolean
  branchExists: boolean
  mainAvailable: boolean
  branchMerged: boolean
}

/**
 * Read-only evidence for whether an agent worktree can be removed safely.
 * `main` is the merge target the feature merge gate uses, so a branch is only
 * reported merged when it is fully contained in the local main ref.
 */
export async function inspectAgentWorktree(props: {
  root: string
  featureId: string
  agentId: string
  branch?: string
}): Promise<AgentWorktreeInspection> {
  const root = resolve(props.root)
  const path = featureAgentWorktreePath({
    root,
    featureId: props.featureId,
    agentId: props.agentId,
  })
  const exists = await worktreeExists(path)
  const dirty = exists
    ? Boolean(
        await runGit(path, ['status', '--porcelain', '--untracked-files=all']).catch(
          () => 'unknown',
        ),
      )
    : false
  const branchExists = props.branch
    ? await runGit(root, [
        'show-ref',
        '--verify',
        '--quiet',
        `refs/heads/${props.branch}`,
      ])
        .then(() => true)
        .catch(() => false)
    : false
  const mainAvailable = await runGit(root, ['rev-parse', '--verify', 'refs/heads/main'])
    .then(() => true)
    .catch(() => false)
  const branchMerged =
    branchExists && mainAvailable
      ? await runGit(root, [
          'merge-base',
          '--is-ancestor',
          `refs/heads/${props.branch}`,
          'refs/heads/main',
        ])
          .then(() => true)
          .catch(() => false)
      : false
  return { exists, dirty, branchExists, mainAvailable, branchMerged }
}

export async function removeAgentWorktree(props: {
  root: string
  featureId: string
  agentId: string
  branch?: string
  /** Explicit deletion of an agent discards its work; merged cleanup must not. */
  force?: boolean
}): Promise<{ removed: boolean; branchRemoved: boolean }> {
  const root = resolve(props.root)
  const path = featureAgentWorktreePath({
    root,
    featureId: props.featureId,
    agentId: props.agentId,
  })
  const inspection = await inspectAgentWorktree({
    root,
    featureId: props.featureId,
    agentId: props.agentId,
    ...(props.branch ? { branch: props.branch } : {}),
  })
  if (!inspection.exists) return { removed: false, branchRemoved: false }
  if (!props.force) {
    if (inspection.dirty) {
      throw new Error(
        `The worktree for ${props.agentId} has uncommitted changes. Commit or discard them, or delete the agent to discard its work.`,
      )
    }
    if (inspection.branchExists && !inspection.mainAvailable) {
      throw new Error(
        'Local main is unavailable, so a merged branch cannot be verified. Update the local main ref and retry.',
      )
    }
    if (inspection.branchExists && !inspection.branchMerged) {
      throw new Error(
        `Branch ${props.branch} is not merged into main. Merge it, or delete the agent to discard its work.`,
      )
    }
  }
  await runGit(root, ['worktree', 'remove', '--force', path]).catch(() => undefined)
  if (!props.branch || !inspection.branchExists)
    return { removed: true, branchRemoved: false }
  const deleted = await runGit(root, ['branch', props.force ? '-D' : '-d', props.branch])
    .then(() => true)
    .catch(() => false)
  // The checks above already proved the branch is contained in main; `-d` is
  // relative to HEAD, so a root checkout on another branch can still refuse it.
  const branchRemoved =
    deleted ||
    (!props.force &&
      Boolean(
        await runGit(root, ['branch', '-D', props.branch])
          .then(() => true)
          .catch(() => false),
      ))
  return { removed: true, branchRemoved }
}

/**
 * Write roots an agent sandbox needs to run git inside its own worktree. A
 * linked worktree keeps its index and HEAD in the canonical repository, and its
 * objects, refs, and reflogs are shared there, so the checkout alone is not
 * enough: `git add`/`commit` otherwise fail on index.lock and ref updates.
 */
export async function worktreeSandboxDirectories(props: {
  root: string
  cwd: string
}): Promise<string[]> {
  const root = resolve(props.root)
  const cwd = resolve(props.cwd)
  if (cwd === root) return []
  const pointer = await readFile(join(cwd, '.git'), 'utf8').catch(() => '')
  const match = pointer.match(/^gitdir:\s*(.+)$/m)
  const gitDirectory = match
    ? resolve(cwd, match[1]!.trim())
    : join(root, '.git', 'worktrees', cwd.split('/').at(-1) ?? '')
  return [
    gitDirectory,
    join(root, '.git', 'objects'),
    join(root, '.git', 'refs'),
    join(root, '.git', 'logs'),
  ]
}
