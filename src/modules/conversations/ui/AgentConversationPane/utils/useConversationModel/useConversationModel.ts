import { useEffect, useState } from 'react'

import type { AgentModelSettingsView } from '../../../../../../schemas/agentModel.schema'
import type { AgentConversation } from '../../../../../../schemas/agentType.schema'
import { apiPost } from '../../../../../../utils/api/api/api'
import { nextEffortFor } from '../conversationEffort/conversationEffort'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The conversation request failed.'

/**
 * The conversation's model and effort. A change shows at once and is saved to
 * the server; a failed save restores the previous choice and reports why.
 */
export function useConversationModel(props: {
  conversation: AgentConversation | undefined
  settings: AgentModelSettingsView | undefined
  modelPath: string
  refresh: () => Promise<unknown>
  onError: (error: string | null) => void
}) {
  const { conversation } = props
  const [modelId, setModelId] = useState('')
  const [effort, setEffort] = useState('')

  useEffect(() => {
    if (!conversation) return
    setModelId(conversation.modelId)
    setEffort(conversation.effort)
  }, [conversation?.id, conversation?.modelId, conversation?.effort])

  const change = async (next: { modelId?: string; effort?: string }): Promise<void> => {
    if (!conversation) return
    const previousModelId = modelId
    const previousEffort = effort
    const requestedModelId = next.modelId ?? modelId
    const requestedEffort = next.modelId
      ? nextEffortFor({
          settings: props.settings,
          modelId: requestedModelId,
          current: effort,
        })
      : (next.effort ?? effort)
    setModelId(requestedModelId)
    setEffort(requestedEffort)
    props.onError(null)
    try {
      await apiPost({
        path: props.modelPath,
        body: { modelId: requestedModelId, effort: requestedEffort },
      })
      await props.refresh()
    } catch (error) {
      setModelId(previousModelId)
      setEffort(previousEffort)
      props.onError(messageOf(error))
    }
  }

  return { modelId, effort, change }
}
