import { useAgentModelsState } from './useAgentModelsState/useAgentModelsState'
import { useAgentModelForm } from './useAgentModelForm/useAgentModelForm'
import { useAgentModelsActions } from './useAgentModelsActions/useAgentModelsActions'
import { type AgentModelsPageProps } from './useAgentModelsState/useAgentModelsState'
export type { AgentModelsPageProps } from './useAgentModelsState/useAgentModelsState'

export function useAgentModelsModel(props: AgentModelsPageProps) {
  const agentModelsState = useAgentModelsState(props)
  const agentModelForm = useAgentModelForm(agentModelsState)
  const agentModelsActions = useAgentModelsActions(agentModelForm)
  return agentModelsActions
}

export type AgentModelsModel = ReturnType<typeof useAgentModelsModel>
