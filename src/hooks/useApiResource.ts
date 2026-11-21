import { useCallback, useEffect } from 'react'
import useSWR from 'swr'

import { apiGet } from '../utils/api'

type ApiResourceState<T> = {
  data: T | null
  error: string | null
  loading: boolean
  lastUpdated: string | null
  refresh: () => void
}

export function useApiResource<T>(props: {
  path: string
  refreshKey?: number
}): ApiResourceState<T> {
  const { data, error, isLoading, mutate } = useSWR<T>(
    [props.path, props.refreshKey],
    ([path]) => apiGet<T>({ path }),
    { revalidateOnFocus: false, keepPreviousData: true },
  )
  const refresh = useCallback(() => {
    void mutate()
  }, [mutate])

  useEffect(() => {
    const source = new EventSource('/api/events')
    const onChange = (): void => {
      void mutate()
    }
    source.addEventListener('message', onChange)
    const interval = window.setInterval(() => {
      void mutate()
    }, 20_000)
    return () => {
      source.removeEventListener('message', onChange)
      source.close()
      window.clearInterval(interval)
    }
  }, [mutate])

  return {
    data: data ?? null,
    error: error ? (error instanceof Error ? error.message : String(error)) : null,
    loading: isLoading,
    lastUpdated: null,
    refresh,
  }
}
