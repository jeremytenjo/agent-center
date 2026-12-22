import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { desktopBridge } from '../../../../utils/host/host/host'
export type BrowserHistoryEntry = {
  url: string
  title: string
  favicon?: string
  visitedAt: number
}

const cacheKey = (): string => projectStorageKey({ key: 'agent-center.browser-history' })
const LIMIT = 150

const listeners = new Set<() => void>()
let entries: BrowserHistoryEntry[] = []
let initialized = false
let snapshot: BrowserHistoryEntry[] = entries
let loadPromise: Promise<void> | null = null

export function safeFavicon(favicon?: string): string | undefined {
  if (!favicon || favicon.length > 262144) return
  try {
    const parsed = new URL(favicon)
    if (['http:', 'https:'].includes(parsed.protocol) && favicon.length <= 2000)
      return favicon
    if (
      parsed.protocol === 'data:' &&
      (favicon.length <= 2000 ||
        /^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(favicon))
    )
      return favicon
  } catch {
    /* Ignore malformed favicons. */
  }
  return undefined
}

export function normalizeBrowserHistoryEntry(value: unknown): BrowserHistoryEntry | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  if (typeof entry.url !== 'string' || typeof entry.title !== 'string') return null
  let url: URL
  try {
    url = new URL(entry.url)
  } catch {
    return null
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    return null
  const visitedAt = Number(entry.visitedAt)
  return {
    url: url.href,
    title: entry.title.trim().slice(0, 500) || url.hostname,
    ...(safeFavicon(typeof entry.favicon === 'string' ? entry.favicon : undefined)
      ? { favicon: entry.favicon as string }
      : {}),
    visitedAt: Number.isFinite(visitedAt) ? visitedAt : Date.now(),
  }
}

function mergeEntries(
  current: BrowserHistoryEntry[],
  incoming: BrowserHistoryEntry[],
): BrowserHistoryEntry[] {
  const merged = new Map<string, BrowserHistoryEntry>()
  for (const entry of [...current, ...incoming]) {
    const existing = merged.get(entry.url)
    if (!existing) {
      merged.set(entry.url, entry)
      continue
    }
    const hostname = new URL(entry.url).hostname
    const title =
      entry.title && entry.title !== hostname
        ? entry.title
        : existing.title || entry.title
    if (entry.visitedAt >= existing.visitedAt) {
      merged.set(entry.url, {
        ...existing,
        ...entry,
        title,
        favicon: entry.favicon ?? existing.favicon,
      })
    } else {
      merged.set(entry.url, { ...existing, title })
    }
  }
  return [...merged.values()]
    .sort((left, right) => right.visitedAt - left.visitedAt)
    .slice(0, LIMIT)
}

function readCache(): BrowserHistoryEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(cacheKey()) ?? '[]')
    if (!Array.isArray(value)) return []
    return mergeEntries(
      [],
      value
        .map(normalizeBrowserHistoryEntry)
        .filter((entry): entry is BrowserHistoryEntry => Boolean(entry)),
    )
  } catch {
    return []
  }
}

function writeCache(): void {
  try {
    window.localStorage.setItem(cacheKey(), JSON.stringify(entries))
  } catch {
    /* History remains available for this session. */
  }
}

function publish(): void {
  entries = mergeEntries(entries, [])
  snapshot = entries
  writeCache()
  listeners.forEach((listener) => listener())
}

function initialize(): void {
  if (initialized) return
  initialized = true
  entries = readCache()
  snapshot = entries
}

export function subscribeBrowserHistory(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getBrowserHistorySnapshot(): BrowserHistoryEntry[] {
  initialize()
  return snapshot
}

export function loadBrowserHistory(): Promise<void> {
  initialize()
  if (loadPromise) return loadPromise
  const bridge = desktopBridge()
  if (!bridge?.loadBrowserHistory) return Promise.resolve()
  loadPromise = Promise.resolve(bridge.loadBrowserHistory())
    .then((payload) => {
      const remote = Array.isArray(payload?.entries)
        ? payload.entries
            .map(normalizeBrowserHistoryEntry)
            .filter((entry): entry is BrowserHistoryEntry => Boolean(entry))
        : []
      entries = mergeEntries(entries, remote)
      publish()
    })
    .catch(() => undefined)
  return loadPromise
}

export function recordBrowserHistory(input: {
  url: string
  title?: string
  favicon?: string
  visitedAt?: number
}): void {
  initialize()
  const entry = normalizeBrowserHistoryEntry({
    url: input.url,
    title: input.title ?? '',
    favicon: input.favicon,
    visitedAt: input.visitedAt ?? Date.now(),
  })
  if (!entry) return
  entries = mergeEntries(entries, [entry])
  publish()
  void Promise.resolve(desktopBridge()?.recordBrowserHistory?.(entry)).catch(
    () => undefined,
  )
}
