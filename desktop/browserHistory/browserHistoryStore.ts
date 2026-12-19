import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { browserFavoritesPath } from '../browserFavoritesPath/browserFavoritesPath'
import { projectIsolation } from '../projects/projectIsolation/projectIsolation'
import {
  mergeBrowserHistory,
  normalizeBrowserHistoryEntry,
  type BrowserHistoryEntry,
} from './browserHistory'

/** A project keeps at most this many history entries and favorites. */
export const BROWSER_ENTRY_LIMIT = 150

type ProjectFile = { userData: string; project: string }

function readEntries(file: string): BrowserHistoryEntry[] {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!Array.isArray(value)) return []
    return value
      .map(normalizeBrowserHistoryEntry)
      .filter((entry): entry is BrowserHistoryEntry => Boolean(entry))
  } catch {
    return []
  }
}

export function readBrowserHistory(props: ProjectFile): BrowserHistoryEntry[] {
  return mergeBrowserHistory([], readEntries(projectIsolation(props).historyFile))
}

export function writeBrowserHistory(
  props: ProjectFile & { entries: BrowserHistoryEntry[] },
): void {
  const file = projectIsolation(props).historyFile
  try {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(
      file,
      JSON.stringify(props.entries.slice(0, BROWSER_ENTRY_LIMIT)),
      'utf8',
    )
  } catch {
    /* History remains available for this session. */
  }
}

export function readBrowserFavorites(props: ProjectFile): BrowserHistoryEntry[] {
  return readEntries(browserFavoritesPath(props)).slice(0, BROWSER_ENTRY_LIMIT)
}

/**
 * Adds, updates or removes one favorite by URL. Adding past the limit throws
 * instead of dropping an older favorite.
 */
export function toggleBrowserFavorite(props: {
  entries: BrowserHistoryEntry[]
  entry: BrowserHistoryEntry
  favorite: boolean
}): { entries: BrowserHistoryEntry[] } {
  const entries = [...props.entries]
  const index = entries.findIndex((item) => item.url === props.entry.url)
  if (props.favorite && index >= 0) entries[index] = props.entry
  else if (props.favorite) entries.push(props.entry)
  else if (index >= 0) entries.splice(index, 1)
  if (entries.length > BROWSER_ENTRY_LIMIT) throw new Error('Favorite limit reached')
  return { entries }
}

export function writeBrowserFavorites(
  props: ProjectFile & { entries: BrowserHistoryEntry[] },
): void {
  const file = browserFavoritesPath(props)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(props.entries), 'utf8')
}
