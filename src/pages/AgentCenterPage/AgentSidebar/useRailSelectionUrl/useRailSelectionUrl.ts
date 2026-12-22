import { useEffect, useState } from 'react'

import {
  leftConversation,
  readAgentChatParam,
  readAgentConversationParam,
  readAgentFeatureParam,
  readStoredAgentConversation,
  writeAgentConversationParam,
  writeStoredAgentConversation,
} from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'

/**
 * The rail's selection as the address states it: the feature, the feature
 * agent and the conversation. The open conversation is also kept for the
 * session, so a rail that mounts again (a phone returning to Chat) shows it.
 */
export function useRailSelectionUrl() {
  const [urlFeatureId, setUrlFeatureId] = useState<string | null>(() =>
    readAgentFeatureParam(),
  )
  const [urlAgentId, setUrlAgentId] = useState<string | null>(() => readAgentChatParam())
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(
    () => readAgentConversationParam() ?? readStoredAgentConversation(),
  )
  useEffect(() => {
    const sync = (event: HashChangeEvent): void => {
      setUrlFeatureId(readAgentFeatureParam())
      setUrlAgentId(readAgentChatParam())
      // Going back from a conversation drops its param; the stored selection
      // must not keep it open.
      if (leftConversation({ oldURL: event.oldURL, newURL: event.newURL }))
        writeStoredAgentConversation({ conversationId: null })
      setSelectedConversationId(
        readAgentConversationParam() ?? readStoredAgentConversation(),
      )
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  // A conversation restored from the session belongs in the address too, so the
  // phone layout (which reads it) shows it full screen like any open chat.
  useEffect(() => {
    if (
      !selectedConversationId ||
      readAgentConversationParam() ||
      readAgentFeatureParam() ||
      readAgentChatParam()
    )
      return
    writeAgentConversationParam(
      { conversationId: selectedConversationId },
      { replace: true },
    )
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    // Only the selection the rail mounted with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    writeStoredAgentConversation({ conversationId: selectedConversationId })
  }, [selectedConversationId])
  return {
    urlFeatureId,
    setUrlFeatureId,
    urlAgentId,
    setUrlAgentId,
    selectedConversationId,
    setSelectedConversationId,
  }
}
