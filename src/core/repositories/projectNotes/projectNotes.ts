import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { readProjectConfig } from '../projectConfig/projectConfig'
import { checkMediaBytes } from '../../content/contentRepository/utils/contentMarkdown'
import { uniqueMediaName } from '../../../lib/uniqueMediaName/uniqueMediaName'

export const PROJECT_NOTES_FILE_NAME = 'agent-center.notes.md'
export const PROJECT_NOTES_MAX_BYTES = 1024 * 1024
/** Images pasted into the notes live in this folder beside the notes file. */
export const PROJECT_NOTES_ASSETS_DIRECTORY = 'agent-center.notes.assets'
export const PROJECT_NOTES_IMAGE_MAX_BYTES = 10 * 1024 * 1024
const NOTES_IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|avif)$/i

export type ProjectNotes = {
  /** Project-relative POSIX path of the notes file. */
  file: string
  content: string
}

/**
 * The notes file sits next to agent-center.config.ts, wherever the project
 * keeps it. A project without a config keeps its notes at the root.
 */
async function resolveNotesFile(props: {
  root: string
}): Promise<{ absolute: string; relative: string }> {
  const root = await realpath(props.root).catch(() => resolve(props.root))
  const config = await readProjectConfig({ root })
  const directory = config.file ? dirname(config.file) : '.'
  const relativePath =
    directory === '.'
      ? PROJECT_NOTES_FILE_NAME
      : `${directory}/${PROJECT_NOTES_FILE_NAME}`
  return { absolute: join(root, relativePath), relative: relativePath }
}

export async function readProjectNotes(props: {
  root: string
}): Promise<{ notes: ProjectNotes }> {
  const file = await resolveNotesFile({ root: props.root })
  const content = await readFile(file.absolute, 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return ''
      throw error
    },
  )
  return { notes: { file: file.relative, content } }
}

/** Writes the whole notes file atomically so a crash never leaves it half written. */
export async function writeProjectNotes(props: {
  root: string
  content: string
}): Promise<{ notes: ProjectNotes }> {
  if (Buffer.byteLength(props.content, 'utf8') > PROJECT_NOTES_MAX_BYTES)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Notes exceed the 1 MiB limit.',
    })
  const file = await resolveNotesFile({ root: props.root })
  const temporary = `${file.absolute}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, props.content, 'utf8')
    await rename(temporary, file.absolute)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
  return { notes: { file: file.relative, content: props.content } }
}

/**
 * Saves an image for the notes and returns the relative Markdown path the
 * notes use for it. The folder follows the notes file, wherever the config is.
 */
export async function writeProjectNotesImage(props: {
  root: string
  fileName: string
  bytes: Buffer
}): Promise<{ image: { src: string; file: string } }> {
  const { name } = uniqueMediaName({ fileName: props.fileName })
  if (!NOTES_IMAGE_EXTENSION.test(name))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Notes accept PNG, JPEG, GIF, WebP or AVIF images.',
    })
  if (props.bytes.length === 0 || props.bytes.length > PROJECT_NOTES_IMAGE_MAX_BYTES)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Notes images must be at most 10 MiB.',
    })
  try {
    checkMediaBytes({ name, bytes: props.bytes })
  } catch {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'The image content does not match its file type.',
    })
  }
  const notes = await resolveNotesFile({ root: props.root })
  const directory = join(dirname(notes.absolute), PROJECT_NOTES_ASSETS_DIRECTORY)
  await mkdir(directory, { recursive: true })
  // `wx` refuses to replace an existing image with the same name.
  await writeFile(join(directory, name), props.bytes, { flag: 'wx' })
  const notesDirectory = dirname(notes.relative)
  const src = `./${PROJECT_NOTES_ASSETS_DIRECTORY}/${name}`
  return {
    image: {
      src,
      file:
        notesDirectory === '.'
          ? src.slice(2)
          : `${notesDirectory}/${PROJECT_NOTES_ASSETS_DIRECTORY}/${name}`,
    },
  }
}
