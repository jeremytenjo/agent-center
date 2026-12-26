import { writeAgentCenterParams } from '../../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiDelete } from '../../../../../../utils/api/api/api'
import type { useAgentSidebarSelection } from '../../useAgentSidebarSelection/useAgentSidebarSelection'
import type { sidebarNavigation } from '../sidebarNavigation/sidebarNavigation'
import type { sidebarInboxActions } from '../sidebarInboxActions/sidebarInboxActions'

type Selection = ReturnType<typeof useAgentSidebarSelection>

type Navigation = ReturnType<typeof sidebarNavigation>
type Inbox = ReturnType<typeof sidebarInboxActions>

/** Deleting, renaming and settling the selected conversation, and undoing a settle. */
export function sidebarConversationActions(props: {
  previous: Selection
  navigation: Navigation
  inbox: Inbox
}) {
  const { selectedConversation, openConversation, closeConversation } = props.navigation
  const { toggleSettled, renameConversation } = props.inbox
  const {
    selectedConversationId,
    setSelectedAgentId,
    load,
    selectedFeature,
    selectedAgentId,
    setSettleToast,
    currentFeature,
    setDeleteError,
    pendingDeleteConversation,
    deletingConversation,
    setDeletingConversation,
    setPendingDeleteConversation,
    savingConversationName,
    conversationName,
    setConversationNameError,
    setSavingConversationName,
    setRenamingConversation,
    settleToast,
  } = props.previous
  const deleteConversation = async (): Promise<void> => {
    if (!pendingDeleteConversation || deletingConversation) return
    setDeletingConversation(true)
    setDeleteError(null)
    try {
      await apiDelete({
        path: `/api/agent-conversations/${encodeURIComponent(pendingDeleteConversation.id)}`,
        body: {},
      })
      if (selectedConversationId === pendingDeleteConversation.id) closeConversation()
      setPendingDeleteConversation(null)
      await load()
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setDeletingConversation(false)
    }
  }
  const saveConversationName = async (): Promise<void> => {
    if (!selectedConversationId || savingConversationName) return
    const name = conversationName.trim()
    if (!name) {
      setConversationNameError('Enter a conversation name.')
      return
    }
    setSavingConversationName(true)
    setConversationNameError(null)
    try {
      await renameConversation(selectedConversationId, name)
      setRenamingConversation(false)
    } catch (failure) {
      setConversationNameError(
        failure instanceof Error ? failure.message : String(failure),
      )
    } finally {
      setSavingConversationName(false)
    }
  }
  const settleSelectedConversation = async (): Promise<void> => {
    if (!selectedConversationId) return
    await toggleSettled({
      target: {
        kind: 'conversation',
        conversationId: selectedConversationId,
        title: selectedConversation?.title ?? 'Untitled conversation',
      },
      settled: Boolean(selectedConversation?.archivedAt),
      running: Boolean(selectedConversation?.workingSince),
      onSettled: closeConversation,
    })
  }
  const undoSettle = async (): Promise<void> => {
    if (!settleToast) return
    const { target, reopen } = settleToast
    setSettleToast(null)
    const { ok } = await toggleSettled({ target, settled: true })
    if (!ok || !reopen || selectedConversationId || selectedFeature || selectedAgentId)
      return
    if (target.kind === 'conversation') openConversation(target.conversationId)
    else if (currentFeature?.id === target.feature.id) {
      setSelectedAgentId(target.agentId)
      writeAgentCenterParams({ featureId: target.feature.id, agentId: target.agentId })
    }
  }
  return {
    deleteConversation,
    saveConversationName,
    settleSelectedConversation,
    undoSettle,
  }
}
