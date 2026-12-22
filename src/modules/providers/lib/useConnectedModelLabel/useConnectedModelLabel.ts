import { useEffect } from 'react'
import useSWR from 'swr'

import { connectedModelFor } from '../../core/agentModels/agentModels'
import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import { apiGet } from '../../../../utils/api/api/api'

export const noAiProviderLabel = 'No AI provider'

/**
 * The model a saved choice runs on, for display. A model whose provider is not
 * connected runs on the connected default, so only a project with no provider
 * anywhere (its own, shared, or the Agent Center accounts) reads as no provider.
 */
export function useConnectedModelLabel(): {
  connectedModel: (
    modelId: string,
    effort: string,
  ) => { modelId: string; effort: string } | null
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
  const connectedModel = (
    modelId: string,
    effort: string,
  ): { modelId: string; effort: string } | null =>
    // Until settings load, show the saved choice rather than a false warning.
    data
      ? connectedModelFor({
          models: data.models,
          defaultModelId: data.defaultModelId,
          defaultEffort: data.defaultEffort,
          modelId,
          effort,
        })
      : { modelId, effort }
  return {
    connectedModel,
    modelLabel: (modelId) => connectedModel(modelId, '')?.modelId ?? noAiProviderLabel,
  }
}
