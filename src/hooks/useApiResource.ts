import { useCallback, useEffect, useRef } from 'react'
import useSWR from 'swr'
import type { ZodType } from 'zod'

import {
  matchesApiEvent,
  type ApiEventFilter,
} from '../lib/apiEvents/matchesApiEvent/matchesApiEvent'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../lib/apiEvents/subscribeApiEvents/subscribeApiEvents'
import { apiGet } from '../utils/api'

type ApiResourceState<T> = {
  data: T | null
  error: string | null
  loading: boolean
  lastUpdated: string | null
  refresh: () => void
}

const DEFAULT_EVENTS: ApiEventFilter = {
  types: ['features-changed', 'project-file-changed'],
}

/** Changes that arrive within this window cause one refetch. */
const MERGE_MS = 250

/**
 * Fetches a resource and keeps it fresh from `/api/events`. It refetches only
 * for the events its filter names, merges refetches that arrive close
 * together, and polls only while nothing pushes changes: when the shared
 * event stream is down, or when no event type concerns the resource.
 */
export function useApiResource<T>(props: {
  /** `null` fetches nothing, for a resource that depends on a selection. */
  path: string | null
  refreshKey?: number
  events?: ApiEventFilter
  pollMs?: number
  /** Validates the response at runtime. */
  schema?: ZodType<T>
}): ApiResourceState<T> {
  const { data, error, isLoading, mutate } = useSWR<T>(
    props.path === null ? null : [props.path, props.refreshKey],
    ([path]: [string, number | undefined]) => apiGet<T>({ path, schema: props.schema }),
    { revalidateOnFocus: false, keepPreviousData: true },
  )
  const refresh = useCallback(() => {
    void mutate()
  }, [mutate])
  const filter = props.events ?? DEFAULT_EVENTS
  const filterKey = JSON.stringify(filter)
  const filterRef = useRef(filter)
  filterRef.current = filter
  const pollMs = props.pollMs ?? 60_000

  useEffect(() => {
    let timer: number | undefined
    const scheduleRefetch = (): void => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        void mutate()
      }, MERGE_MS)
    }
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (
          event.type === API_EVENTS_RECONNECTED ||
          matchesApiEvent({ event, filter: filterRef.current }).matches
        )
          scheduleRefetch()
      },
    })
    const pushes = filterRef.current.types.length > 0
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return
      if (pushes && subscription.connected()) return
      void mutate()
    }, pollMs)
    return () => {
      subscription.unsubscribe()
      window.clearInterval(interval)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [mutate, filterKey, pollMs])

  return {
    data: data ?? null,
    error: error ? (error instanceof Error ? error.message : String(error)) : null,
    loading: isLoading,
    lastUpdated: null,
    refresh,
  }
}
