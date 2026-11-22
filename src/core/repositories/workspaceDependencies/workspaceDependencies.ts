import { access, mkdir, symlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const exists = (path: string): Promise<boolean> =>
  access(path)
    .then(() => true)
    .catch(() => false)

/**
 * A worktree checkout has no node_modules of its own. Link the canonical ones so
 * commands run inside it (the CLI, tests, a build, a dev server) resolve the same
 * dependencies instead of failing on a missing install.
 */
export async function linkWorkspaceDependencies(props: {
  root: string
  workspace: string
}): Promise<void> {
  if (props.workspace === props.root) return
  const directories = [
    'node_modules',
    join('integrations', 'agent-center', 'node_modules'),
  ]
  await Promise.all(
    directories.map(async (relative) => {
      const source = join(props.root, relative)
      const target = join(props.workspace, relative)
      if (await exists(target)) return
      if (!(await exists(source))) return
      await mkdir(dirname(target), { recursive: true })
      await symlink(source, target, 'dir').catch(() => undefined)
    }),
  )
}
