import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'

import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import { apiGet } from '../../../../utils/api/api/api'

/** The planning model and effort, seeded from the settings each time the dialog opens. */
export function usePlanningModel(props: { open: boolean }) {
  const { data: modelSettings, mutate: mutateModelSettings } =
    useSWR<AgentModelSettingsView>(
      '/api/agent-models',
      (path) => apiGet<AgentModelSettingsView>({ path }),
      { revalidateOnFocus: true },
    )
  const [modelId, setModelId] = useState('')
  const [effort, setEffort] = useState('')
  const opened = useRef(false)

  useEffect(() => {
    const refresh = (): void => {
      void mutateModelSettings()
    }
    window.addEventListener('agent-models-changed', refresh)
    return () => window.removeEventListener('agent-models-changed', refresh)
  }, [mutateModelSettings])

  useEffect(() => {
    if (!props.open) {
      opened.current = false
      return
    }
    if (opened.current) return
    opened.current = true
    if (!modelSettings) return
    setModelId(modelSettings.planningModelId)
    setEffort(modelSettings.planningEffort)
  }, [props.open, modelSettings])

  useEffect(() => {
    if (!modelSettings) return
    setModelId((current) => current || modelSettings.planningModelId)
    setEffort((current) => current || modelSettings.planningEffort)
  }, [modelSettings])

  const enabledModels = modelSettings?.models.filter((model) => model.enabled) ?? []
  const selectedModel = enabledModels.find((model) => model.id === modelId)
  const efforts = selectedModel?.efforts?.length
    ? selectedModel.efforts
    : ['low', 'medium', 'high']
  const effectiveEffort = efforts.includes(effort)
    ? effort
    : selectedModel?.defaultEffort && efforts.includes(selectedModel.defaultEffort)
      ? selectedModel.defaultEffort
      : efforts[0]

  const changeModel = (value: string): void => {
    setModelId(value)
    const model = enabledModels.find((candidate) => candidate.id === value)
    const nextEfforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
    setEffort(
      modelSettings && nextEfforts.includes(modelSettings.defaultEffort)
        ? modelSettings.defaultEffort
        : model?.defaultEffort && nextEfforts.includes(model.defaultEffort)
          ? model.defaultEffort
          : nextEfforts[0],
    )
  }

  return {
    modelSettings,
    modelId,
    changeModel,
    setEffort,
    enabledModels,
    selectedModel,
    efforts,
    effectiveEffort,
  }
}
