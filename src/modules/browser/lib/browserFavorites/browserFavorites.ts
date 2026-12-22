import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import {
  normalizeBrowserHistoryEntry,
  type BrowserHistoryEntry,
} from '../browserHistory/browserHistory'
import { desktopBridge } from '../../../../utils/host/host/host'

const cacheKey = (): string =>
  projectStorageKey({ key: 'agent-center.browser-favorites' })
const listeners = new Set<() => void>()
let entries: BrowserHistoryEntry[] = []
let loading: Promise<void> | undefined

let initialized = false
function initialize(): void {
  if (initialized) return
  initialized = true
  try {
    if (typeof window !== 'undefined') {
      const saved: unknown = JSON.parse(window.localStorage.getItem(cacheKey()) ?? '[]')
      if (Array.isArray(saved))
        entries = saved
          .map(normalizeBrowserHistoryEntry)
          .filter((entry): entry is BrowserHistoryEntry => Boolean(entry))
    }
  } catch {
    /* Ignore a corrupt cache. */
  }
}

function publish(props: { entries: BrowserHistoryEntry[] }): void {
  entries = props.entries
  try {
    window.localStorage.setItem(cacheKey(), JSON.stringify(entries))
  } catch {
    /* Keep the in-memory list. */
  }
  listeners.forEach((listener) => listener())
}

export function subscribeBrowserFavorites(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getBrowserFavoritesSnapshot(): BrowserHistoryEntry[] {
  initialize()
  return entries
}

export function loadBrowserFavorites(): Promise<void> {
  initialize()
  if (loading) return loading
  const bridge = desktopBridge()
  if (!bridge?.loadBrowserFavorites) return Promise.resolve()
  loading = bridge
    .loadBrowserFavorites()
    .then((result) => {
      publish({
        entries: result.entries
          .map(normalizeBrowserHistoryEntry)
          .filter((entry): entry is BrowserHistoryEntry => Boolean(entry)),
      })
    })
    .catch(() => undefined)
  return loading
}

export async function setBrowserFavorite(props: {
  entry: BrowserHistoryEntry
  favorite: boolean
}): Promise<void> {
  const entry = normalizeBrowserHistoryEntry(props.entry)
  if (!entry) return
  await loadBrowserFavorites()
  const bridge = desktopBridge()
  if (bridge?.setBrowserFavorite) {
    const result = await bridge.setBrowserFavorite(entry, props.favorite)
    publish({
      entries: result.entries
        .map(normalizeBrowserHistoryEntry)
        .filter((item): item is BrowserHistoryEntry => Boolean(item)),
    })
    return
  }
  publish({
    entries: props.favorite
      ? [...entries.filter((item) => item.url !== entry.url), entry]
      : entries.filter((item) => item.url !== entry.url),
  })
}
