import path from 'node:path'
import { shell } from 'electron'

/**
 * Opens a project's folder, or highlights a specific file inside it in Finder /
 * Explorer. Refuses paths outside the project root.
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
  if (target !== root && !target.startsWith(root + path.sep))
    throw new Error('Cannot reveal a path outside the project.')
  shell.showItemInFolder(target)
}
