import { mkdir, readdir, readFile, rename, rmdir, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { serializeHqPage } from '../hqFrontMatter/hqFrontMatter'
import { writeFileAtomically } from '../hqFiles/hqFiles'

/** The old Notes tab's file and image folder, next to agent-center.config.ts. */
const PROJECT_NOTES_FILE_NAME = 'agent-center.notes.md'
const PROJECT_NOTES_ASSETS_DIRECTORY = 'agent-center.notes.assets'

export const HQ_NOTES_PAGE_ID = 'notes'
export const HQ_ASSETS_FOLDER = 'assets'

const running = new Map<string, Promise<{ migrated: boolean }>>()

/**
 * Moves the old Notes tab's `agent-center.notes.md` and its images into HQ as
 * the page `notes`, once. Image links are rewritten to the new folder. An HQ
 * that already has a `notes` page is left alone, and so is the old file.
 */
export function migrateProjectNotes(props: {
  root: string
  hqDirectory: string
}): Promise<{ migrated: boolean }> {
  const existing = running.get(props.hqDirectory)
  if (existing) return existing
  const next = migrate(props).finally(() => running.delete(props.hqDirectory))
  running.set(props.hqDirectory, next)
  return next
}

async function migrate(props: { hqDirectory: string }): Promise<{ migrated: boolean }> {
  const projectDirectory = dirname(props.hqDirectory)
  const oldFile = join(projectDirectory, PROJECT_NOTES_FILE_NAME)
  const oldAssets = join(projectDirectory, PROJECT_NOTES_ASSETS_DIRECTORY)
  const target = join(props.hqDirectory, `${HQ_NOTES_PAGE_ID}.md`)
  const [source, targetExists] = await Promise.all([
    readFile(oldFile, 'utf8').catch(() => null),
    stat(target).then(
      () => true,
      () => false,
    ),
  ])
  if (source === null || targetExists) return { migrated: false }

  const assets = join(props.hqDirectory, HQ_ASSETS_FOLDER)
  const images = await readdir(oldAssets, { withFileTypes: true }).catch(() => [])
  const files = images.filter((item) => item.isFile()).map((item) => item.name)
  if (files.length) await mkdir(assets, { recursive: true })
  const moved = await Promise.all(
    files.map(async (name) => {
      const taken = await stat(join(assets, name)).then(
        () => true,
        () => false,
      )
      const finalName = taken ? `notes-${name}` : name
      await rename(join(oldAssets, name), join(assets, finalName))
      return { from: name, to: finalName }
    }),
  )
  const body = moved.reduce(
    (text, item) =>
      text
        .split(`./${PROJECT_NOTES_ASSETS_DIRECTORY}/${item.from}`)
        .join(`./${HQ_ASSETS_FOLDER}/${item.to}`)
        .split(`./${PROJECT_NOTES_ASSETS_DIRECTORY}/${encodeURI(item.from)}`)
        .join(`./${HQ_ASSETS_FOLDER}/${encodeURI(item.to)}`),
    source,
  )
  const { source: page } = serializeHqPage({ frontMatter: { title: 'Notes' }, body })
  await writeFileAtomically({ file: target, content: page })
  await unlink(oldFile)
  await rmdir(oldAssets).catch(() => undefined)
  return { migrated: true }
}
