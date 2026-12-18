import { realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { readProjectConfig } from '../../../../core/repositories/projectConfig/projectConfig'

export const HQ_FOLDER_NAME = 'hq'

/**
 * HQ's folder sits next to agent-center.config.ts, wherever the project keeps
 * it; a project without a config keeps it at the root. `relative` is the
 * project-relative POSIX path.
 */
export async function resolveHqDirectory(props: { root: string }): Promise<{
  root: string
  absolute: string
  relative: string
}> {
  const root = await realpath(props.root).catch(() => resolve(props.root))
  const config = await readProjectConfig({ root })
  const directory = config.file ? dirname(config.file) : '.'
  const relativePath =
    directory === '.' ? HQ_FOLDER_NAME : `${directory}/${HQ_FOLDER_NAME}`
  return { root, absolute: join(root, relativePath), relative: relativePath }
}
