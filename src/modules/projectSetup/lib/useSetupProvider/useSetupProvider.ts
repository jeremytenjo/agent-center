import useSWR from 'swr'

import type { AgentModelSettingsView } from '@agent-center/schemas/agentModel.schema'
import { readSetupProvider } from '../projectSetup/projectSetup'
import { apiGet } from '@agent-center/utils/api/api/api'

/** Whether the project has a usable provider for the setup chat. */
export function useSetupProvider(): {
  ready: boolean
  loading: boolean
  modelId: string | null
  effort: string | null
  refresh: () => void
} {
  const { data, isLoading, mutate } = useSWR<AgentModelSettingsView>(
    '/api/agent-models',
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const provider = readSetupProvider(data)
  return {
    ready: provider.ready,
    loading: !data && isLoading,
    modelId: provider.model?.id ?? null,
    effort: provider.model?.defaultEffort ?? data?.defaultEffort ?? null,
    refresh: () => void mutate(),
  }
}
