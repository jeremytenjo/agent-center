import { useEffect, useRef } from 'react'
import { preload, useSWRConfig, type Cache, type SWRConfiguration, type State } from 'swr'
import useSWRSubscription from 'swr/subscription'

import { projectApiBase } from '../../gatewayApi/gatewayApi'

const CACHE_STORAGE_KEY = 'ac_phone_swr_cache_v1'
const MAX_PERSISTED_ENTRIES = 80
const MAX_PERSISTED_BYTES = 1_500_000
const PERSIST_DEBOUNCE_MS = 1_000
const EVENT_MERGE_MS = 200

type PersistedEntry = [string, unknown]

function canUseStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
  } catch {
    return false
  }
}

/** Whether an SWR cache key is safe and useful to persist across PWA reloads. */
function isPersistableKey(key: string): boolean {
  // Skip SWR subscription keys (`$sub$...`) and transient pairing state.
  if (key.startsWith('$sub$')) return false
  if (key === '/gateway/session') return false
  return true
}

function readPersistedCache(): Map<string, State<unknown, unknown>> {
  const map = new Map<string, State<unknown, unknown>>()
  if (!canUseStorage()) return map
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY)
    if (!raw) return map
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return map
    for (const item of parsed) {
      if (!Array.isArray(item) || typeof item[0] !== 'string') continue
      if (!isPersistableKey(item[0])) continue
      map.set(item[0], { data: item[1] })
    }
  } catch {
    // Ignore corrupt or inaccessible storage.
  }
  return map
}

function writePersistedCache(map: Map<string, State<unknown, unknown>>): void {
  if (!canUseStorage()) return
  try {
    const entries: PersistedEntry[] = []
    for (const [key, state] of map.entries()) {
      if (!isPersistableKey(key)) continue
      if (state?.data === undefined || state.error !== undefined) continue
      entries.push([key, state.data])
    }
    const trimmed = entries.slice(-MAX_PERSISTED_ENTRIES)
    let serialized = JSON.stringify(trimmed)
    while (serialized.length > MAX_PERSISTED_BYTES && trimmed.length > 1) {
      trimmed.shift()
      serialized = JSON.stringify(trimmed)
    }
    if (serialized.length <= MAX_PERSISTED_BYTES)
      window.localStorage.setItem(CACHE_STORAGE_KEY, serialized)
  } catch {
    // Quota exceeded or private browsing — skip silently.
  }
}

/** Clears persisted SWR data (for example when a device is no longer paired). */
export function clearPhoneSwrCache(): void {
  if (!canUseStorage()) return
  try {
    window.localStorage.removeItem(CACHE_STORAGE_KEY)
  } catch {
    // Ignore storage errors.
  }
}

/**
 * LocalStorage-backed SWR cache provider so reopening the Home Screen PWA
 * renders cached projects, conversations, HQ pages, and email immediately
 * while SWR revalidates in the background.
 */
export function createPhoneSwrCache(): Cache<unknown> {
  const map = readPersistedCache()
  let timer: number | null = null

  const flush = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer)
      timer = null
    }
    writePersistedCache(map)
  }

  const scheduleFlush = (): void => {
    if (typeof window === 'undefined' || timer !== null) return
    timer = window.setTimeout(() => {
      timer = null
      writePersistedCache(map)
    }, PERSIST_DEBOUNCE_MS)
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
      map.set(key, value as State<unknown, unknown>)
      if (isPersistableKey(key)) scheduleFlush()
    },
    delete: (key) => {
      map.delete(key)
      if (isPersistableKey(key)) scheduleFlush()
    },
  }
}

/** Shared root SWR configuration for the phone PWA. */
export const phoneSwrConfig: SWRConfiguration = {
  provider: createPhoneSwrCache,
  revalidateOnFocus: true,
  revalidateOnReconnect: true,
  dedupingInterval: 2000,
  keepPreviousData: true,
  errorRetryCount: 3,
}

/** Scope base prefix for a phone gateway request (`personal` or a project id). */
export function phoneScopeBase(scope: string): string {
  return scope === 'personal' ? '/personal' : projectApiBase(scope)
}

/** Fetches a JSON endpoint for a specific phone scope without relying on global `apiBase`. */
export async function fetchPhoneScopeJson<T>(props: {
  scope: string
  path: string
}): Promise<T> {
  const response = await fetch(`${phoneScopeBase(props.scope)}${props.path}`, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
  const body: unknown = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new Error(
      (body as { error?: { message?: string } }).error?.message ??
        `${response.status} ${response.statusText}`,
    )
  return body as T
}

/** Warms SWR's cache for a `[scope, path]` endpoint before navigation. */
export function preloadPhoneEndpoint(props: { scope: string; path: string }): void {
  void preload([props.scope, props.path] as const, ([scope, path]) =>
    fetchPhoneScopeJson({ scope, path }),
  )
}

type PhoneEventState = {
  connected: boolean
  lastEventType?: string
  lastEventAt?: string
}

type ServerEvent = {
  type?: unknown
  at?: unknown
}

function matchesEventBucket(props: { eventType: string; path: string }): boolean {
  const { eventType, path } = props
  if (eventType === 'reconnected') return true
  if (eventType === 'agent-conversations-changed')
    return path.startsWith('/api/agent-conversations') || path === '/api/agent-types'
  if (eventType === 'features-changed') return path.startsWith('/api/features')
  if (eventType === 'hq-changed') return path.startsWith('/api/hq')
  if (eventType === 'jobs-changed') return path.startsWith('/api/jobs')
  if (eventType === 'email-changed') return path.startsWith('/api/email')
  return false
}

/**
 * Subscribes to the project's or Personal Assistant's `/api/events` SSE stream
 * via `useSWRSubscription`. Multiple callers with the same `scope` share one
 * `EventSource`, and incoming events revalidate only the matching SWR keys in
 * that scope.
 */
export function usePhoneEvents(props: { scope: string | null }): PhoneEventState {
  const { mutate } = useSWRConfig()
  const mutateRef = useRef(mutate)
  mutateRef.current = mutate

  // Track whether this hook is running in an environment with EventSource.
  const canStream = typeof EventSource !== 'undefined'
  const key = props.scope && canStream ? (['phone-events', props.scope] as const) : null

  const { data } = useSWRSubscription<
    PhoneEventState,
    Error,
    readonly ['phone-events', string] | null
  >(key, ([, scope], { next }) => {
    const source = new EventSource(`${phoneScopeBase(scope)}/api/events`)
    let connectedBefore = false
    const pendingTypes = new Set<string>()
    let mergeTimer: number | null = null

    const flushRevalidation = (): void => {
      mergeTimer = null
      const types = [...pendingTypes]
      pendingTypes.clear()
      if (types.length === 0) return
      void mutateRef.current(
        (cacheKey) => {
          if (!Array.isArray(cacheKey) || cacheKey.length < 2) return false
          const [keyScope, keyPath] = cacheKey
          if (keyScope !== scope || typeof keyPath !== 'string') return false
          return types.some((eventType) =>
            matchesEventBucket({ eventType, path: keyPath }),
          )
        },
        undefined,
        { revalidate: true },
      )
    }

    const scheduleRevalidation = (eventType: string): void => {
      pendingTypes.add(eventType)
      if (mergeTimer !== null) return
      mergeTimer = window.setTimeout(flushRevalidation, EVENT_MERGE_MS)
    }

    source.onopen = () => {
      next(null, (prev) => ({ ...prev, connected: true }))
    }

    source.onerror = () => {
      next(null, (prev) => ({ ...prev, connected: false }))
    }

    source.onmessage = (message) => {
      let parsed: ServerEvent
      try {
        parsed = JSON.parse(String(message.data)) as ServerEvent
      } catch {
        return
      }
      if (typeof parsed.type !== 'string') return
      const at = typeof parsed.at === 'string' ? parsed.at : undefined
      if (parsed.type === 'connected') {
        next(null, { connected: true, lastEventType: 'connected', lastEventAt: at })
        if (connectedBefore) scheduleRevalidation('reconnected')
        connectedBefore = true
        return
      }
      next(null, { connected: true, lastEventType: parsed.type, lastEventAt: at })
      scheduleRevalidation(parsed.type)
    }

    return () => {
      if (mergeTimer !== null) window.clearTimeout(mergeTimer)
      pendingTypes.clear()
      source.close()
    }
  })

  useEffect(() => {
    // Keep mutateRef current without restarting the EventSource subscription.
    mutateRef.current = mutate
  }, [mutate])

  return data ?? { connected: false }
}
