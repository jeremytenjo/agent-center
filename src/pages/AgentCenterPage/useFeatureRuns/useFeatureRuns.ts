import useSWR from 'swr'

import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'
import { apiGet } from '@agent-center/utils/api/api/api'
import type { ListedRun } from '../agentCenterTypes'

/**
 * Every feature's agent runs, polled while the page is open. Run history stays
 * on the Mac: behind the phone gateway there is none to read.
 */
export function useFeatureRuns(): {
  runs: ListedRun[] | null
  error: string | null
  mutateRuns: () => Promise<unknown>
} {
  const available = useHostCapability('featureRuns')
  const { data, error, mutate } = useSWR<{ runs: ListedRun[] }>(
    available ? '/api/agents' : null,
    (path: string) => apiGet<{ runs: ListedRun[] }>({ path }),
    { refreshInterval: 3000, revalidateOnFocus: true },
  )
  return {
    runs: data?.runs ?? null,
    error: error ? (error instanceof Error ? error.message : String(error)) : null,
    mutateRuns: () => mutate(),
  }
}
