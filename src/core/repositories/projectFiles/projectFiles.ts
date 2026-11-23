import { createHash } from 'node:crypto'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { ERROR_CODES, FeatureManagerError } from '../../errors/FeatureManagerError'
import { readIgnoredPaths } from './utils/readIgnoredPaths'

const maxSize = 1024 * 1024
function fail(props: { message: string; conflict?: boolean }): never {
  throw new FeatureManagerError({
    code: props.conflict ? ERROR_CODES.conflict : ERROR_CODES.invalidArguments,
    message: props.message,
  })
}
export async function resolveProjectFile(props: { root: string; path: string }) {
  if (
    isAbsolute(props.path) ||
    props.path.includes('\0') ||
    props.path.split(/[\\/]/).some((part) => part === '..' || part === '.git')
  )
    fail({ message: 'Invalid project path.' })
  const root = await realpath(props.root)
  const target = join(root, props.path)
  const rel = relative(root, target)
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    fail({ message: 'Invalid project path.' })
  let current = root
  for (const part of rel.split(sep).filter(Boolean)) {
    current = join(current, part)
    if ((await lstat(current)).isSymbolicLink())
      fail({ message: 'Symbolic links cannot be opened.' })
  }
  return { target }
}
function version(props: { contents: Buffer }) {
  return { version: createHash('sha256').update(props.contents).digest('hex') }
}
async function readText(props: { handle: Awaited<ReturnType<typeof open>> }) {
  const info = await props.handle.stat()
  if (!info.isFile() || info.size > maxSize)
    fail({ message: 'Only files up to 1 MB can be edited.' })
  const contents = await props.handle.readFile()
  if (contents.includes(0)) fail({ message: 'Binary files cannot be edited.' })
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(contents)
  } catch {
    return fail({ message: 'Only UTF-8 text files can be edited.' })
  }
  return { text, version: version({ contents }).version }
}
export async function listProjectFiles(props: {
  root: string
  path: string
  includeIgnored?: boolean
}) {
  const { target } = await resolveProjectFile(props)
  const entries = (await readdir(target, { withFileTypes: true })).filter(
    (entry) =>
      entry.name !== '.git' &&
      !entry.isSymbolicLink() &&
      (entry.isFile() || entry.isDirectory()),
  )
  const ignored = props.includeIgnored
    ? (
        await readIgnoredPaths({
          root: props.root,
          paths: entries.map((entry) =>
            props.path ? `${props.path}/${entry.name}` : entry.name,
          ),
        })
      ).ignored
    : new Set<string>()
  return {
    entries: entries
      .map((entry) => {
        const path = props.path ? `${props.path}/${entry.name}` : entry.name
        return {
          name: entry.name,
          path,
          type: entry.isDirectory() ? ('directory' as const) : ('file' as const),
          ignored: ignored.has(path),
        }
      })
      .sort((a, b) =>
        a.type === b.type
          ? a.name.localeCompare(b.name)
          : a.type === 'directory'
            ? -1
            : 1,
      ),
  }
}
export async function readProjectFile(props: { root: string; path: string }) {
  const { target } = await resolveProjectFile(props)
  const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    return await readText({ handle })
  } finally {
    await handle.close()
  }
}
export async function openProjectMedia(props: { root: string; path: string }) {
  const { target } = await resolveProjectFile(props)
  const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const info = await handle.stat()
    if (!info.isFile()) fail({ message: 'Only regular files can be previewed.' })
    return { handle, size: info.size }
  } catch (error) {
    await handle.close()
    throw error
  }
}
export async function saveProjectFile(props: {
  root: string
  path: string
  text: string
  version: string
}) {
  if (Buffer.byteLength(props.text) > maxSize || props.text.includes('\0'))
    fail({ message: 'Only text files up to 1 MB can be saved.' })
  const { target } = await resolveProjectFile(props)
  const handle = await open(target, constants.O_RDWR | (constants.O_NOFOLLOW ?? 0))
  try {
    const previous = await readText({ handle })
    if (previous.version !== props.version)
      fail({
        message: 'This file changed on disk. Reload it before saving.',
        conflict: true,
      })
    const contents = Buffer.from(props.text, 'utf8')
    let offset = 0
    while (offset < contents.length) {
      const { bytesWritten } = await handle.write(
        contents,
        offset,
        contents.length - offset,
        offset,
      )
      if (!bytesWritten) throw new Error('Could not write the file.')
      offset += bytesWritten
    }
    await handle.truncate(contents.length)
    return version({ contents })
  } finally {
    await handle.close()
  }
}
