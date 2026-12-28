import path from 'node:path'
import { shell } from 'electron'

import { projectDataDirectory } from '../../src/core/storage/projectDataDirectory/projectDataDirectory'

/**
 * Opens a project's folder, or highlights a specific file inside it in Finder /
 * Explorer. Agent worktrees live in the project's app data folder, so a path
 * there is allowed too; anything else outside the project is refused.
 */
export async function revealProjectPath(props: {
  projectRoot: string
  relativePath?: unknown
}): Promise<void> {
  if (typeof props.relativePath !== 'string' || !props.relativePath.trim()) {
    const error = await shell.openPath(props.projectRoot)
    if (error) throw new Error(error)
    return
  }
  const root = path.resolve(props.projectRoot)
  const target = path.resolve(root, props.relativePath.trim())
  const data = path.resolve(projectDataDirectory({ root }))
  const within = (parent: string) =>
    target === parent || target.startsWith(parent + path.sep)
  if (!within(root) && !within(data))
    throw new Error('Cannot reveal a path outside the project.')
  shell.showItemInFolder(target)
}
