import {
  clearComputerUse,
  isComputerUseCall,
  markComputerUse,
} from '../../../../../core/agents/computerUseMarkers/computerUseMarkers'
import type { ProviderEvent } from '../../../../../schemas/providerEvent.schema'

/**
 * Marks the agent as using computer use on its run's first call to the
 * computer use server, and clears the mark when the run settles, so the menu
 * bar can show it. A failed write never affects the run.
 */
export function computerUseMark(props: { root: string; agentId?: string }): {
  observe: (item: Extract<ProviderEvent, { kind: 'activity' }>) => void
  clear: () => void
} {
  let marked = false
  const { agentId } = props
  return {
    observe: (item) => {
      if (marked || !agentId || item.type !== 'mcpToolCall') return
      if (!isComputerUseCall({ server: item.server, tool: item.tool })) return
      marked = true
      try {
        markComputerUse({ root: props.root, agentId })
      } catch {
        /* The mark is only a display hint. */
      }
    },
    clear: () => {
      if (!marked || !agentId) return
      try {
        clearComputerUse({ root: props.root, agentId })
      } catch {
        /* A leftover mark is ignored once its run is no longer running. */
      }
    },
  }
}
