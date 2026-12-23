import {
  attachmentLimitError,
  attachmentsFit,
} from '../../../../../modules/conversations/core/chatAttachments/chatAttachments'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  postConversationInboxAction,
  type ConversationInboxAction,
} from '../../../../../modules/conversations/lib/conversationInboxAction/conversationInboxAction'
import {
  clearAgentDraft,
  readAgentDraft,
  writeAgentDraft,
} from '../../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { requestComposerFocus } from '../../../../../modules/conversations/lib/composerFocus/composerFocus'
import { useProjectSetup } from '../../../../../modules/projectSetup/lib/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../../../../modules/projectSetup/lib/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../../../../modules/projectSetup/lib/projectSetup/projectSetup'
import { type NotificationItem } from '../../../../../app/shells/NotificationPopover/notificationSources/notificationSources'
import {
  OPEN_NOTIFICATION_EVENT,
  takePendingNotification,
} from '../../../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { resolveNotificationTarget } from '../../../../../utils/navigation/notificationTarget/notificationTarget'
import {
  writeStoredAgentConversation,
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiDelete, apiPost } from '../../../../../utils/api/api/api'
import {
  type FeatureAgentsResponse,
  type ListedAgent,
  type ListedFeature,
} from '../../../agentCenterTypes'
import { type SettleTarget, settleKey } from '../../../SettleToast/SettleToast'
import type { useAgentSidebarSelection } from '../useAgentSidebarSelection/useAgentSidebarSelection'

export function useAgentSidebarActions(
  previous: ReturnType<typeof useAgentSidebarSelection>,
) {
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
    props,
    selectedFeature,
    selectedAgentId,
    setSettleToast,
    runOptimisticSettle,
    currentFeature,
    selectedAgent,
    settling,
    creatingAgent,
    setCreatingAgent,
    featureAttachments,
    setFeatureAttachments,
    newAgentMessage,
    featureConversationAgent,
    featureModelId,
    featureEffort,
    setPendingFeatureMessage,
    pendingDelete,
    setDeletingAgent,
    setDeleteError,
    setPendingDelete,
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
    mutateAgents,
    features,
  } = previous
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
  const setup = useProjectSetup()
  const setupProvider = useSetupProvider()
  const [startingSetup, setStartingSetup] = useState(false)
  const startSetup = async (): Promise<void> => {
    if (startingSetup) return
    setStartingSetup(true)
    setActionError(null)
    try {
      const result = await startProjectSetupChat({
        issues: setup.issues,
        needsProvider: !setupProvider.ready,
      })
      openConversation(result.conversationId)
      void load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setStartingSetup(false)
    }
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
    writeAgentCenterParams({ featureId: null, agentId: null })
    writeAgentConversationParam({ conversationId })
  }
  const closeConversation = (): void => {
    setSelectedConversationId(null)
    writeStoredAgentConversation({ conversationId: null })
    writeAgentConversationParam({ conversationId: null })
  }
  const autoOpenedConversation = useRef(false)
  useEffect(() => {
    if (autoOpenedConversation.current || !props.autoOpenConversationId) return
    if (selectedConversationId || selectedFeature || selectedAgentId) return
    const exists = (agentConversations?.groups ?? []).some((group) =>
      group.conversations.some(
        (conversation) => conversation.id === props.autoOpenConversationId,
      ),
    )
    if (!exists) return
    autoOpenedConversation.current = true
    openConversation(props.autoOpenConversationId)
  }, [
    agentConversations,
    props.autoOpenConversationId,
    selectedAgentId,
    selectedConversationId,
    selectedFeature,
  ])
  const startedConversation = (started: { conversationId: string }): void => {
    openConversation(started.conversationId)
    void load()
  }
  const openNewAgent = (): void => {
    setActionError(null)
    setNewAgentOpen(true)
  }
  const inboxAction = async (
    feature: ListedFeature,
    agent: Pick<ListedAgent, 'id'>,
    action: 'read' | 'unread' | 'pin' | 'unpin' | 'archive' | 'unarchive',
  ): Promise<{ ok: boolean }> => {
    setActionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/chat-agents/${encodeURIComponent(agent.id)}/inbox`,
        body: { action },
      })
      await load()
      return { ok: true }
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
      return { ok: false }
    }
  }
  const conversationInbox = async (
    conversationId: string,
    action: ConversationInboxAction,
  ): Promise<{ ok: boolean }> => {
    setActionError(null)
    try {
      await postConversationInboxAction({ conversationId, action })
      await load()
      return { ok: true }
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
      return { ok: false }
    }
  }
  const renameConversation = async (
    conversationId: string,
    title: string,
  ): Promise<void> => {
    await apiPost({
      path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/title`,
      body: { title },
    })
    await load()
  }
  const toggleSettled = async (props: {
    target: SettleTarget
    settled: boolean
    onSettled?: () => void
  }): Promise<{ ok: boolean }> => {
    const key = settleKey({ target: props.target })
    const clearToast = () =>
      setSettleToast((toast) =>
        toast && settleKey({ target: toast.target }) === key ? null : toast,
      )
    return runOptimisticSettle({
      key,
      settled: props.settled,
      onStart: () => {
        if (props.settled) clearToast()
        else {
          setSettleToast({ target: props.target, reopen: Boolean(props.onSettled) })
          props.onSettled?.()
        }
      },
      onFailure: () => {
        if (!props.settled) clearToast()
      },
      request: () => {
        const action = props.settled ? 'unarchive' : 'archive'
        return props.target.kind === 'conversation'
          ? conversationInbox(props.target.conversationId, action)
          : inboxAction(props.target.feature, { id: props.target.agentId }, action)
      },
    })
  }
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
  const openNotification = useCallback(
    (notification: NotificationItem): void => {
      if (notification.conversationId && !notification.featureId) {
        openConversation(notification.conversationId)
        return
      }
      void (async () => {
        const fresh = await mutateAgents().catch(() => undefined)
        const pool = fresh?.features ?? features ?? []
        const target = resolveNotificationTarget({ notification, features: pool })
        const feature = target
          ? pool.find((candidate) => candidate.id === target.featureId)
          : undefined
        if (!target || !feature) return
        setSelectedFeature(feature)
        setSelectedAgentId(target.agentId)
        setSelectedConversationId(null)
        setSearch('')
        requestComposerFocus()
        writeAgentCenterParams({ featureId: feature.id, agentId: target.agentId })
      })()
    },
    [features, mutateAgents],
  )
  const openNotificationRef = useRef(openNotification)
  openNotificationRef.current = openNotification
  // The desktop title bar owns the bell; it may open this rail to show a
  // notification, so take the request on mount and on each later event.
  useEffect(() => {
    const take = (): void => {
      const notification = takePendingNotification()
      if (notification) openNotificationRef.current(notification)
    }
    take()
    window.addEventListener(OPEN_NOTIFICATION_EVENT, take)
    return () => window.removeEventListener(OPEN_NOTIFICATION_EVENT, take)
  }, [])
  return {
    ...previous,
    selectedConversation,
    openFeature,
    pinFeature,
    openAgent,
    setup,
    setupProvider,
    startingSetup,
    setStartingSetup,
    startSetup,
    openConversation,
    closeConversation,
    autoOpenedConversation,
    startedConversation,
    openNewAgent,
    inboxAction,
    conversationInbox,
    renameConversation,
    toggleSettled,
    selectedAgentSettling,
    completeSelectedAgent,
    createAgent,
    addFeatureAttachments,
    updateNewAgentMessage,
    startFeatureChat,
    deleteCompletedAgent,
    deleteConversation,
    saveConversationName,
    settleSelectedConversation,
    undoSettle,
    openNotification,
    openNotificationRef,
  }
}
