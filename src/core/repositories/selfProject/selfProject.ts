import { access, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'

import { runGitSync } from '../../git/runGit/runGit'

/**
 * Agent Center can open its own repository as a project. The host app runs
 * from a snapshot (a linked worktree of that repository) or, in source mode,
 * from the checkout itself; both share one git directory.
 */

function gitCommonDirectory(props: { root: string }): string | null {
  const result = runGitSync({
    root: props.root,
    args: ['rev-parse', '--path-format=absolute', '--git-common-dir'],
  })
  return (result.ok && result.stdout) || null
}

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  )

/** True when `root` is a checkout of the Agent Center repository. */
export async function isAgentCenterRepository(props: { root: string }): Promise<boolean> {
  try {
    const manifest = JSON.parse(
      await readFile(path.join(props.root, 'package.json'), 'utf8'),
    ) as { name?: unknown }
    return (
      manifest.name === 'agent-center' &&
      (await exists(path.join(props.root, 'src', 'cli', 'ac.ts')))
    )
  } catch {
    return false
  }
}

/**
 * The main checkout of the repository the host runs from, so the Projects
 * screen can list it. Null when the host is not an Agent Center git checkout.
 */
export async function findAgentCenterRepository(props: {
  hostHome: string
}): Promise<{ repo: string | null }> {
  const common = gitCommonDirectory({ root: props.hostHome })
  if (!common || path.basename(common) !== '.git') return { repo: null }
  const repo = await realpath(path.dirname(common)).catch(() => null)
  if (!repo || !(await isAgentCenterRepository({ root: repo }))) return { repo: null }
  return { repo }
}

/** True when `root` belongs to the same repository the host runs from. */
export async function isHostRepository(props: {
  root: string
  hostHome: string
}): Promise<boolean> {
  const [project, host] = [props.root, props.hostHome].map((root) =>
    gitCommonDirectory({ root }),
  )
  if (!project || !host) return false
  const [a, b] = await Promise.all(
    [project, host].map((dir) => realpath(dir).catch(() => dir)),
  )
  return a === b && (await isAgentCenterRepository({ root: props.root }))
}
