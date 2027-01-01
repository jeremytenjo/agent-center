import { readAgentDraft } from '../../../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { requestComposerFocus } from '../../../../../../modules/conversations/lib/composerFocus/composerFocus'
import {
  closeAgentConversation,
  writeStoredAgentConversation,
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '../../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiPost } from '../../../../../../utils/api/api/api'
import { type ListedAgent, type ListedFeature } from '../../../../agentCenterTypes'
import type { useAgentSidebarSelection } from '../../useAgentSidebarSelection/useAgentSidebarSelection'

type Selection = ReturnType<typeof useAgentSidebarSelection>

/** Opening and closing features, feature agents and conversations in the rail. */
export function sidebarNavigation(props: { previous: Selection }) {
  const {
    selectedConversationId,
    agentConversations,
    setSearch,
    setShowCompleted,
    setSelectedAgentId,
    setSelectedFeature,
    setSelectedConversationId,
    setNewAgentMessage,
    setActionError,
    load,
    canManageFeatureAgents,
    setNewAgentOpen,
    setUrlFeatureId,
    setUrlAgentId,
  } = props.previous
  const selectedConversation = selectedConversationId
    ? ((agentConversations?.groups ?? [])
        .flatMap((group) => group.conversations)
        .find((conversation) => conversation.id === selectedConversationId) ?? null)
    : null
  const openFeature = (feature: ListedFeature): void => {
    setSearch('')
    setShowCompleted(false)
    setSelectedAgentId(null)
    setSelectedFeature(feature)
    setSelectedConversationId(null)
    setNewAgentMessage(readAgentDraft(feature.id, 'new'))
    writeAgentCenterParams({ featureId: feature.id, agentId: null })
    writeAgentConversationParam({ conversationId: null })
  }
  const pinFeature = async (feature: ListedFeature, pinned: boolean): Promise<void> => {
    setActionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/pin`,
        body: { pinned },
      })
      await load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const openAgent = (feature: ListedFeature, agent: ListedAgent): void => {
    setActionError(null)
    setSearch('')
    requestComposerFocus()
    setSelectedAgentId(agent.id)
    setSelectedFeature(feature)
    setSelectedConversationId(null)
    writeAgentCenterParams({ featureId: feature.id, agentId: agent.id })
    writeAgentConversationParam({ conversationId: null })
    if (canManageFeatureAgents)
      void apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/chat-agents/${encodeURIComponent(agent.id)}/active`,
        body: {},
      }).catch((failure) =>
        setActionError(failure instanceof Error ? failure.message : String(failure)),
      )
    void apiPost({
      path: `/api/features/${encodeURIComponent(feature.id)}/chat-agents/${encodeURIComponent(agent.id)}/inbox`,
      body: { action: 'read' },
    })
      .then(() => load())
      .catch(() => undefined)
  }
  const openConversation = (conversationId: string): void => {
    setNewAgentOpen(false)
    writeStoredAgentConversation({ conversationId })
    setActionError(null)
    setSearch('')
    requestComposerFocus()
    setSelectedFeature(null)
    setSelectedAgentId(null)
    setUrlFeatureId(null)
    setUrlAgentId(null)
    setSelectedConversationId(conversationId)
    // One history entry per opened chat: the feature it was opened from is
    // replaced, and the conversation is pushed.
    writeAgentCenterParams({ featureId: null, agentId: null }, { replace: true })
    writeAgentConversationParam({ conversationId })
  }
  const closeConversation = (): void => {
    setSelectedConversationId(null)
    writeStoredAgentConversation({ conversationId: null })
    closeAgentConversation()
  }
  const startedConversation = (started: { conversationId: string }): void => {
    openConversation(started.conversationId)
    void load()
  }
  const openNewAgent = (): void => {
    setActionError(null)
    setNewAgentOpen(true)
  }
  return {
    selectedConversation,
    openFeature,
    pinFeature,
    openAgent,
    openConversation,
    closeConversation,
    startedConversation,
    openNewAgent,
  }
}
