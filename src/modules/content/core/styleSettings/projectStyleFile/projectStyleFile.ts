import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { checkContentDirectory } from '../../content/checkContentDirectory/checkContentDirectory'

/**
 * A project's style override is a tracked Markdown file in its `content/`
 * folder (`content/writing-style.md`, `content/video-style.md`): the file
 * existing means the project overrides the global style.
 */
export function projectStyleFile(props: { repositoryRoot: string; kind: string }): {
  directory: string
  file: string
  relativePath: string
} {
  const directory = join(props.repositoryRoot, 'content')
  const name = `${props.kind}-style.md`
  return { directory, file: join(directory, name), relativePath: `content/${name}` }
}

/** Reads the project's override; a missing file (or a non-file) is no override. */
export function readProjectStyleFile(props: { repositoryRoot: string; kind: string }): {
  override: boolean
  prompt: string
  updatedAt: string | null
} {
  const none = { override: false, prompt: '', updatedAt: null }
  const { directory, file } = projectStyleFile(props)
  if (!checkContentDirectory({ root: props.repositoryRoot, path: directory }).exists)
    return none
  const info = lstatSync(file, { throwIfNoEntry: false })
  if (!info?.isFile()) return none
  return {
    override: true,
    prompt: readFileSync(file, 'utf8').replace(/\r?\n$/, ''),
    updatedAt: info.mtime.toISOString(),
  }
}

/** Writes the override file, or removes it when the project stops overriding. */
export function writeProjectStyleFile(props: {
  repositoryRoot: string
  kind: string
  override: boolean
  prompt: string
}): void {
  const { directory, file } = projectStyleFile(props)
  if (!props.override) {
    if (!checkContentDirectory({ root: props.repositoryRoot, path: directory }).exists)
      return
    if (lstatSync(file, { throwIfNoEntry: false })?.isFile()) rmSync(file)
    return
  }
  checkContentDirectory({ root: props.repositoryRoot, path: directory, create: true })
  const existing = lstatSync(file, { throwIfNoEntry: false })
  if (existing && !existing.isFile())
    throw new AgentCenterError({
      message: `${projectStyleFile(props).relativePath} must be a regular file, not a link or folder.`,
      code: ERROR_CODES.repositoryBoundary,
    })
  const temporary = `${file}.${process.pid}.tmp`
  const text = props.prompt.endsWith('\n') ? props.prompt : `${props.prompt}\n`
  writeFileSync(temporary, props.prompt ? text : '')
  renameSync(temporary, file)
}
