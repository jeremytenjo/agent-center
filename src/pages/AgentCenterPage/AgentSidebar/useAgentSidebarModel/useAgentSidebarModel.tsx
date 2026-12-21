import { useAgentSidebarData } from './useAgentSidebarData/useAgentSidebarData'
import { useAgentSidebarSelection } from './useAgentSidebarSelection/useAgentSidebarSelection'
import { useAgentSidebarActions } from './useAgentSidebarActions/useAgentSidebarActions'
import { useAgentSidebarRows } from './useAgentSidebarRows/useAgentSidebarRows'
import { type AgentSidebarProps } from './useAgentSidebarData/useAgentSidebarData'
export type { AgentSidebarProps } from './useAgentSidebarData/useAgentSidebarData'

export function useAgentSidebarModel(props: AgentSidebarProps) {
  const data = useAgentSidebarData(props)
  const selection = useAgentSidebarSelection(data)
  const actions = useAgentSidebarActions(selection)
  const rows = useAgentSidebarRows(actions)
  return rows
}

export type AgentSidebarModel = ReturnType<typeof useAgentSidebarModel>
