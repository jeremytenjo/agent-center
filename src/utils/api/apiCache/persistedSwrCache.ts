import type { Cache, SWRConfiguration, State } from 'swr'

const CACHE_STORAGE_PREFIX = 'ac_swr_cache_v2:'
const LEGACY_CACHE_STORAGE_KEY = 'ac_phone_swr_cache_v1'
const MAX_PERSISTED_ENTRIES = 80
const MAX_PERSISTED_BYTES = 1_500_000
const PERSIST_DEBOUNCE_MS = 1_000
/** Older saved answers are not shown: a week-old inbox misleads more than a skeleton. */
const MAX_PERSISTED_AGE_MS = 24 * 60 * 60 * 1000
let cacheGeneration = 0

/** A saved answer: its SWR key, its data and when it was received (ms). */
type PersistedEntry = [string, unknown, number]
type SavedAt = Map<string, number>

function canUseStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
  } catch {
    return false
  }
}

/** Whether an SWR cache key is safe and useful to persist across PWA reloads. */
function isPersistableKey(key: string): boolean {
  // Skip SWR subscription keys (`$sub$...`) and transient gateway state.
  if (key.startsWith('$sub$')) return false
  return !key.includes('/gateway/')
}

function readPersistedCache(
  storageKey: string,
  savedAt: SavedAt,
): Map<string, State<unknown, unknown>> {
  const map = new Map<string, State<unknown, unknown>>()
  if (!canUseStorage()) return map
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return map
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return map
    const now = Date.now()
    for (const item of parsed) {
      if (!Array.isArray(item) || typeof item[0] !== 'string') continue
      if (!isPersistableKey(item[0])) continue
      // Entries without a time predate the age limit; treat them as stale.
      const at = item[2]
      if (typeof at !== 'number' || now - at > MAX_PERSISTED_AGE_MS) continue
      map.set(item[0], { data: item[1] })
      savedAt.set(item[0], at)
    }
  } catch {
    // Ignore corrupt or inaccessible storage.
  }
  return map
}

/** The newest entries that fit in `maxBytes`, as the stored JSON array. */
function serializeNewest(
  map: Map<string, State<unknown, unknown>>,
  savedAt: SavedAt,
  maxBytes: number,
): string {
  const keys = [...map.keys()].filter(
    (key) => isPersistableKey(key) && map.get(key)?.data !== undefined,
  )
  // Keep the newest entries that fit, serializing each one at most once and
  // none past the limit (re-serializing the whole cache per dropped entry
  // took tens of milliseconds once it outgrew the limit).
  const kept: string[] = []
  let bytes = 2
  const now = Date.now()
  for (let index = keys.length - 1; index >= 0; index -= 1) {
    if (kept.length >= MAX_PERSISTED_ENTRIES) break
    const key = keys[index]!
    const at = savedAt.get(key) ?? now
    const entry = JSON.stringify([key, map.get(key)?.data, at] satisfies PersistedEntry)
    if (bytes + entry.length + 1 > maxBytes) {
      if (kept.length === 0) continue
      break
    }
    kept.push(entry)
    bytes += entry.length + 1
  }
  return `[${kept.reverse().join(',')}]`
}

function writePersistedCache(
  storageKey: string,
  map: Map<string, State<unknown, unknown>>,
  savedAt: SavedAt,
): void {
  if (!canUseStorage()) return
  try {
    window.localStorage.setItem(
      storageKey,
      serializeNewest(map, savedAt, MAX_PERSISTED_BYTES),
    )
    return
  } catch {
    // Usually the origin's quota, which every gateway scope shares. A failed
    // write keeps the previous copy, which then shows on every launch, so drop
    // it and retry once with less.
  }
  try {
    window.localStorage.removeItem(storageKey)
    window.localStorage.setItem(
      storageKey,
      serializeNewest(map, savedAt, MAX_PERSISTED_BYTES / 4),
    )
  } catch {
    // Still full or private browsing: nothing stored beats a stale copy.
    try {
      window.localStorage.removeItem(storageKey)
    } catch {
      // Ignore storage errors.
    }
  }
}

/** Clears every persisted response, for example when a phone is no longer paired. */
export function clearPersistedSwrCache(): void {
  cacheGeneration += 1
  if (!canUseStorage()) return
  try {
    Object.keys(window.localStorage)
      .filter(
        (key) => key.startsWith(CACHE_STORAGE_PREFIX) || key === LEGACY_CACHE_STORAGE_KEY,
      )
      .forEach((key) => window.localStorage.removeItem(key))
  } catch {
    // Ignore storage errors.
  }
}

/**
 * A localStorage-backed SWR cache, so reopening the Home Screen app shows the
 * last conversations, HQ pages and email at once while `useApiResource`
 * revalidates them. `scope` keeps each server's responses apart: behind the
 * phone gateway every project shares one origin and the same API paths.
 */
function createPersistedSwrCache(props: { scope: string }): Cache<unknown> {
  const generation = cacheGeneration
  const storageKey = `${CACHE_STORAGE_PREFIX}${props.scope}`
  const savedAt: SavedAt = new Map()
  const map = readPersistedCache(storageKey, savedAt)
  let timer: number | null = null

  // SWR sets an entry for every loading and validating change; only a changed
  // response is worth rewriting the stored copy for.
  let dirty = false
  const flush = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer)
      timer = null
    }
    if (!dirty || generation !== cacheGeneration) return
    dirty = false
    writePersistedCache(storageKey, map, savedAt)
  }

  const scheduleFlush = (): void => {
    dirty = true
    if (typeof window === 'undefined' || timer !== null) return
    timer = window.setTimeout(flush, PERSIST_DEBOUNCE_MS)
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush()
    })
  }

  return {
    keys: () => map.keys(),
    get: (key) => map.get(key) as State<unknown, unknown> | undefined,
    set: (key, value) => {
      const previous = map.get(key)?.data
      map.set(key, value as State<unknown, unknown>)
      if (
        isPersistableKey(key) &&
        (value as State<unknown, unknown>)?.data !== previous
      ) {
        savedAt.set(key, Date.now())
        scheduleFlush()
      }
    },
    delete: (key) => {
      map.delete(key)
      savedAt.delete(key)
      if (isPersistableKey(key)) scheduleFlush()
    },
  }
}

/** The root SWR configuration that persists responses for one server scope. */
export function persistedSwrConfig(props: { scope: string }): SWRConfiguration {
  return {
    provider: () => createPersistedSwrCache({ scope: props.scope }),
    revalidateOnReconnect: true,
    dedupingInterval: 2000,
    keepPreviousData: true,
    errorRetryCount: 3,
  }
}
