import { isAbsolute, relative, sep } from 'node:path'

import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'

const childPath = (parent: string, path: string): string | null => {
  const part = relative(parent, path)
  if (!part || part === '..' || part.startsWith(`..${sep}`) || isAbsolute(part))
    return null
  return part.split(sep).join('/')
}

/**
 * The stable key of an activity source: its path relative to the project, or
 * `.agent-center/<path>` for a file in the project's app data folder
 * (conversations moved there from `.agent-center/` in the project, and keep
 * the keys their recorded activity already uses). Null outside both.
 */
export function activitySourceKey(props: { root: string; path: string }): string | null {
  const inProject = childPath(props.root, props.path)
  if (inProject) return inProject
  const local = childPath(projectDataDirectory({ root: props.root }), props.path)
  return local ? `.agent-center/${local}` : null
}
