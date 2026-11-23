import { existsSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Returns the checkout a feature agent actually edits when it runs in a git
 * worktree, so task scope and diffs use that checkout while state and the plan
 * stay on the canonical root.
 */
export function resolveWorktreeRoot(props: {
  root: string
  cwd?: string
}): string | undefined {
  if (!props.cwd) return undefined
  try {
    const root = realpathSync(props.root)
    const cwd = realpathSync(props.cwd)
    if (cwd === root) return undefined
    if (
      !existsSync(join(cwd, 'features')) &&
      !existsSync(join(cwd, 'agent-center.config.ts')) &&
      !existsSync(join(cwd, 'integrations', 'agent-center'))
    )
      return undefined
    return cwd
  } catch {
    return undefined
  }
}
