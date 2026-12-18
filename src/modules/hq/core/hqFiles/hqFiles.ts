import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'

/** Writes a file through a temporary sibling so a crash never leaves half a file. */
export async function writeFileAtomically(props: {
  file: string
  content: string | Buffer
}): Promise<{ file: string }> {
  await mkdir(dirname(props.file), { recursive: true })
  const temporary = `${props.file}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, props.content)
    await rename(temporary, props.file)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
  return { file: props.file }
}

/**
 * Resolves a path under the HQ folder and refuses one that leaves it or runs
 * through a symbolic link, so a page id can never reach another file.
 */
export async function containedHqPath(props: {
  hqDirectory: string
  relativePath: string
}): Promise<{ absolute: string }> {
  const absolute = resolve(props.hqDirectory, props.relativePath)
  const inside = relative(props.hqDirectory, absolute)
  if (!inside || inside.startsWith('..') || inside.split(sep).includes('..'))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'That path is outside HQ.',
    })
  // Every existing segment must be a real folder or file, never a link.
  const segments = inside.split(sep)
  let current = props.hqDirectory
  for (const segment of segments) {
    current = resolve(current, segment)
    const info = await lstat(current).catch(() => null)
    if (!info) break
    if (info.isSymbolicLink())
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'HQ does not follow symbolic links.',
      })
  }
  return { absolute }
}

export function hqNotFound(props: { what: string }): never {
  throw new AgentCenterError({
    code: ERROR_CODES.selectionNotFound,
    message: `${props.what} was not found.`,
  })
}
