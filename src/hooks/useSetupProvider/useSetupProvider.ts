import useSWR from 'swr'

import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import { readSetupProvider } from '../../lib/projectSetup/projectSetup'
import { apiGet } from '../../utils/api'

/** Whether the project's default model has a usable provider for the setup chat. */
export function useSetupProvider(): { ready: boolean; loading: boolean } {
  const { data, isLoading } = useSWR<AgentModelSettingsView>(
    '/api/agent-models',
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  return { ready: readSetupProvider(data).ready, loading: !data && isLoading }
}
