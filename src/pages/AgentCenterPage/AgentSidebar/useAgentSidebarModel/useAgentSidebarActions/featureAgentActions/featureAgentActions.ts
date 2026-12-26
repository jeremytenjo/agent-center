import {
  attachmentLimitError,
  attachmentsFit,
} from '../../../../../../modules/conversations/core/chatAttachments/chatAttachments'
import {
  clearAgentDraft,
  writeAgentDraft,
} from '../../../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { requestComposerFocus } from '../../../../../../modules/conversations/lib/composerFocus/composerFocus'
import { writeAgentCenterParams } from '../../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiDelete, apiPost } from '../../../../../../utils/api/api/api'
import { type FeatureAgentsResponse } from '../../../../agentCenterTypes'
import type { useAgentSidebarSelection } from '../../useAgentSidebarSelection/useAgentSidebarSelection'
import type { sidebarInboxActions } from '../sidebarInboxActions/sidebarInboxActions'

type Selection = ReturnType<typeof useAgentSidebarSelection>

type ToggleSettled = ReturnType<typeof sidebarInboxActions>['toggleSettled']

/** Sends the first message of a feature chat, reusing the feature's open agent when it has one. */
function startFeatureChatFor(props: { previous: Selection }) {
  const {
    setSelectedAgentId,
    setNewAgentMessage,
    setActionError,
    load,
    currentFeature,
    creatingAgent,
    setCreatingAgent,
    featureAttachments,
    setFeatureAttachments,
    newAgentMessage,
    featureConversationAgent,
    featureModelId,
    featureEffort,
    setPendingFeatureMessage,
  } = props.previous
  const startFeatureChat = async (): Promise<void> => {
    if (!currentFeature || creatingAgent) return
    const text = newAgentMessage.trim()
    if (!text && featureAttachments.length === 0) return
    setCreatingAgent(true)
    setActionError(null)
    try {
      const agentPath = (id: string, action: string): string =>
        `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents/${encodeURIComponent(id)}/${action}`
      let agentId =
        featureConversationAgent?.id ??
        [...currentFeature.agents].reverse().find((agent) => !agent.archivedAt)?.id
      const existing = agentId
        ? currentFeature.agents.find((candidate) => candidate.id === agentId)
        : undefined
      if (agentId && existing) {
        // The two settings updates are independent; send them together instead of
        // stacking two round trips before the message can be delivered.
        const updates: Promise<unknown>[] = []
        if (featureModelId && featureModelId !== existing.modelId)
          updates.push(
            apiPost({
              path: agentPath(agentId, 'model'),
              body: { modelId: featureModelId },
            }),
          )
        if (featureEffort && featureEffort !== existing.reasoningEffort)
          updates.push(
            apiPost({
              path: agentPath(agentId, 'effort'),
              body: { effort: featureEffort },
            }),
          )
        if (updates.length > 0) await Promise.all(updates)
      }
      if (!agentId) {
        const result = await apiPost<FeatureAgentsResponse>({
          path: `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents`,
          body: {
            name: 'New agent',
            ...(featureModelId ? { modelId: featureModelId } : {}),
            ...(featureEffort ? { effort: featureEffort } : {}),
          },
        })
        agentId = result.activeAgentId || result.agents.at(-1)?.id
      }
      if (!agentId) throw new Error('Could not start the conversation.')
      const files = featureAttachments
      clearAgentDraft(currentFeature.id, 'new')
      setNewAgentMessage('')
      setFeatureAttachments([])
      setPendingFeatureMessage({
        id: `feature-message-${Date.now()}`,
        text,
        files,
      })
      setSelectedAgentId(agentId)
      requestComposerFocus()
      writeAgentCenterParams({ featureId: currentFeature.id, agentId })
      void load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreatingAgent(false)
    }
  }
  return startFeatureChat
}

/** Creating, settling and deleting the selected feature's agents. */
export function featureAgentActions(props: {
  previous: Selection
  toggleSettled: ToggleSettled
}) {
  const { toggleSettled } = props
  const {
    setSearch,
    setSelectedAgentId,
    setNewAgentMessage,
    setActionError,
    load,
    currentFeature,
    selectedAgent,
    settling,
    creatingAgent,
    setCreatingAgent,
    featureAttachments,
    setFeatureAttachments,
    pendingDelete,
    setDeletingAgent,
    setDeleteError,
    setPendingDelete,
  } = props.previous
  const selectedAgentSettling = Boolean(
    currentFeature &&
    selectedAgent &&
    settling.has(`agent:${currentFeature.id}:${selectedAgent.id}`),
  )
  const completeSelectedAgent = async (): Promise<void> => {
    if (!currentFeature || !selectedAgent) return
    const settled = Boolean(selectedAgent.archivedAt)
    const close = () => {
      setSelectedAgentId(null)
      setSearch('')
      writeAgentCenterParams({ agentId: null })
    }
    const { ok } = await toggleSettled({
      target: {
        kind: 'agent',
        feature: currentFeature,
        agentId: selectedAgent.id,
        title: selectedAgent.name,
      },
      settled,
      running: selectedAgent.status === 'working',
      onSettled: close,
    })
    if (ok && settled) close()
  }
  const createAgent = async (): Promise<void> => {
    if (!currentFeature || creatingAgent) return
    setCreatingAgent(true)
    setActionError(null)
    try {
      const result = await apiPost<FeatureAgentsResponse>({
        path: `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents`,
        body: { name: 'New agent' },
      })
      setSearch('')
      setSelectedAgentId(result.activeAgentId)
      requestComposerFocus()
      writeAgentCenterParams({
        featureId: currentFeature.id,
        agentId: result.activeAgentId,
      })
      void load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreatingAgent(false)
    }
  }
  const addFeatureAttachments = (files: File[]): void => {
    if (files.length === 0) return
    const next = [...featureAttachments, ...files]
    if (!attachmentsFit({ files: next })) {
      setActionError(attachmentLimitError)
      return
    }
    setActionError(null)
    setFeatureAttachments(next)
  }
  const updateNewAgentMessage = (value: string): void => {
    setNewAgentMessage(value)
    if (currentFeature) writeAgentDraft(currentFeature.id, 'new', value)
  }
  const startFeatureChat = startFeatureChatFor({ previous: props.previous })
  const deleteCompletedAgent = async (): Promise<void> => {
    if (!pendingDelete || !currentFeature) return
    setDeletingAgent(true)
    setDeleteError(null)
    try {
      await apiDelete({
        path: `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents/${encodeURIComponent(pendingDelete.id)}`,
        body: {},
      })
      setPendingDelete(null)
      await load()
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setDeletingAgent(false)
    }
  }
  return {
    selectedAgentSettling,
    completeSelectedAgent,
    createAgent,
    addFeatureAttachments,
    updateNewAgentMessage,
    startFeatureChat,
    deleteCompletedAgent,
  }
}
