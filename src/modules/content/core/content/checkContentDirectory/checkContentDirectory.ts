import { lstatSync, mkdirSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'

export function checkContentDirectory(props: {
  root: string
  path: string
  create?: boolean
}) {
  const child = relative(props.root, props.path)
  if (
    isAbsolute(child) ||
    child
      .split(sep)
      .some((segment) => ['..', '.git', '.agent-center'].includes(segment.toLowerCase()))
  )
    throw new AgentCenterError({
      message:
        'Content path must stay within the owning repository’s content directories.',
      code: ERROR_CODES.repositoryBoundary,
    })
  let current = props.root
  const exists = child
    .split(sep)
    .filter(Boolean)
    .every((name) => {
      current = join(current, name)
      let info = lstatSync(current, { throwIfNoEntry: false })
      if (!info && props.create) {
        try {
          mkdirSync(current)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        }
        info = lstatSync(current, { throwIfNoEntry: false })
      }
      if (!info) return false
      if (!info.isDirectory())
        throw new AgentCenterError({
          message: `${relative(props.root, current)} must be a real directory. Content directories cannot use symbolic links.`,
          code: ERROR_CODES.repositoryBoundary,
        })
      return true
    })
  return { exists }
}
