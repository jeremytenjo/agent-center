import useSWR from 'swr'

import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import { readSetupProvider } from '../../lib/projectSetup/projectSetup'
import { apiGet } from '../../utils/api'

/** Whether the project has a usable provider for the setup chat. */
export function useSetupProvider(): {
  ready: boolean
  loading: boolean
  refresh: () => void
} {
  const { data, isLoading, mutate } = useSWR<AgentModelSettingsView>(
    '/api/agent-models',
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  return {
    ready: readSetupProvider(data).ready,
    loading: !data && isLoading,
    refresh: () => void mutate(),
  }
}
