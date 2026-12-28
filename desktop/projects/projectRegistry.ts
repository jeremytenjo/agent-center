import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import {
  readProjects,
  type Files,
} from '../../src/core/repositories/readProjects/readProjects'
import { STORAGE_MARKER } from '../../src/core/storage/projectDataDirectory/projectDataDirectory'

/**
 * The id a project's app data folder already has: its storage marker records
 * the root. A build that did not know ids may have rewritten the registry
 * without them; the project gets the same folder back instead of a new one.
 */
export function recoveredProjectId(props: {
  file: string
  directory: string
}): string | null {
  const folder = path.join(path.dirname(props.file), 'projects')
  let names: string[] = []
  try {
    names = fs.readdirSync(folder)
  } catch {
    return null
  }
  for (const name of names) {
    if (!/^[A-Za-z0-9-]{8,64}$/.test(name)) continue
    try {
      const marker = JSON.parse(
        fs.readFileSync(path.join(folder, name, STORAGE_MARKER), 'utf8'),
      ) as { root?: unknown }
      if (marker.root === props.directory) return name
    } catch {
      // A folder without a readable marker names no project.
    }
  }
  return null
}

/** A project's id: the one it has, the one its app data folder recorded, or a new one. */
export function projectIdFor(props: {
  file: string
  directory: string
  id?: string
}): string {
  return props.id ?? recoveredProjectId(props) ?? randomUUID()
}

/** One stored registry entry; the id survives every rewrite of the list. */
export function registryEntry(item: {
  id?: string
  name: string
  path: string
  pinned?: boolean
}) {
  return {
    ...(item.id ? { id: item.id } : {}),
    name: item.name,
    path: item.path,
    ...(item.pinned ? { pinned: true } : {}),
  }
}

/** Gives every registered project an id, once, so its app data folder has a stable name. */
export function ensureProjectIds(props: Files): { changed: boolean } {
  if (!fs.existsSync(props.file)) return { changed: false }
  const { projects } = readProjects({ file: props.file, legacyFile: '' })
  if (projects.every((item) => item.id)) return { changed: false }
  fs.writeFileSync(
    props.file,
    JSON.stringify(
      {
        projects: projects.map((item) =>
          registryEntry({
            ...item,
            id: projectIdFor({ file: props.file, directory: item.path, id: item.id }),
          }),
        ),
      },
      null,
      2,
    ),
  )
  return { changed: true }
}
