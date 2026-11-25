import { useEffect } from 'react'
import useSWR from 'swr'

import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import { apiGet } from '../../utils/api'

export const noAiProviderLabel = 'No AI provider'

/**
 * Names a saved model for display. The settings view lists only models of
 * connected providers, so a model missing from it reads as no provider instead
 * of a built-in default that cannot run.
 */
export function useConnectedModelLabel(): {
  modelLabel: (modelId: string) => string
} {
  const { data, mutate } = useSWR<AgentModelSettingsView>(
    '/api/agent-models',
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  useEffect(() => {
    const onChanged = (): void => void mutate()
    window.addEventListener('agent-models-changed', onChanged)
    return () => window.removeEventListener('agent-models-changed', onChanged)
  }, [mutate])
  return {
    modelLabel: (modelId) =>
      !data || data.models.some((model) => model.id === modelId)
        ? modelId
        : noAiProviderLabel,
  }
}
