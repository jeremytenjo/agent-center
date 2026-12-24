import { useHostCapability } from '../../../utils/host/host/hostCapabilities'
import { useFeatureRuns } from '../useFeatureRuns/useFeatureRuns'
import { featureConversationItems } from '../../../modules/conversations/lib/featureConversationItems/featureConversationItems'
import { useConversationQueue } from '../../../modules/conversations/lib/useConversationQueue/useConversationQueue'
import { useOptimisticMessages } from '../../../modules/conversations/lib/useOptimisticMessages/useOptimisticMessages'
import { useDraftAttachments } from '../../../modules/conversations/lib/useDraftAttachments/useDraftAttachments'
import { useConversation } from '../../../modules/conversations/lib/useConversation/useConversation'
import {
  agentDraftKey,
  readAgentDraft,
} from '../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { composerFocusEvent } from '../../../modules/conversations/lib/composerFocus/composerFocus'
import { conversationItemText } from '../../../modules/conversations/ui/ConversationMessage/ConversationMessage'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFeatureTaskPlan } from '../../../utils/features/useFeatureTaskPlan/useFeatureTaskPlan'
import { type ListedRun } from '../agentCenterTypes'
import type { AgentCenterPageProps } from '../AgentCenterPage'
import {
  useAgentModelSettings,
  useAgentReadTracking,
  useDeliveryToast,
  useFeatureAgentsList,
  useSessionSourceControl,
  useSessionUiState,
} from './useFeatureAgentSessionParts/useFeatureAgentSessionParts'

export function useFeatureAgentSession(props: AgentCenterPageProps) {
  const { runs, error, mutateRuns } = useFeatureRuns()
  const sourceControl = useHostCapability('sourceControl.read')
  const canManageAgents = useHostCapability('featureAgents.manage')
  const [selected, setSelected] = useState<ListedRun | null>(() =>
    props.selectedFeature
      ? {
          id: 'feature',
          taskId: '',
          planVersion: '',
          status: 'completed',
          startedAt: new Date().toISOString(),
          featureId: props.selectedFeature.id,
          featureTitle: props.selectedFeature.title,
          taskTitle: '',
        }
      : null,
  )
  const appliedSelection = useRef<number | undefined>(
    props.selectedFeature ? props.selectionVersion : undefined,
  )
  const ui = useSessionUiState()
  const { setMessage, composerRef, messagesRef, stickToBottom, setLiveStartedAt } = ui
  const { delivery, setDelivery, hiddenMessageIds } = ui
  const { deliveryToast } = useDeliveryToast({ delivery, setDelivery })
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(
    props.initialAgentId ?? null,
  )
  const draftAgentId = selected?.id === 'feature' ? selectedAgentId : selected?.id
  const {
    attachments,
    setAttachments,
    ready: attachmentsReady,
    error: attachmentDraftError,
  } = useDraftAttachments({
    draftKey:
      selected && draftAgentId ? agentDraftKey(selected.featureId, draftAgentId) : null,
  })
  const queueStorageKey =
    selected?.id === 'feature' && selectedAgentId
      ? `ac:agent-queue:${selected.featureId}:${selectedAgentId}`
      : null
  const {
    messages: queuedMessages,
    setMessages: setQueuedMessages,
    ready: queueReady,
    error: queueError,
  } = useConversationQueue({ queueKey: queueStorageKey })
  const sourceControlState = useSessionSourceControl({
    selected,
    selectedAgentId,
    sourceControl,
  })
  const wasAgentBusy = useRef(false)
  const refresh = useCallback(() => {
    void mutateRuns()
  }, [mutateRuns])
  useEffect(() => {
    if (props.selectedFeature && appliedSelection.current !== props.selectionVersion) {
      appliedSelection.current = props.selectionVersion
      setSelected({
        id: 'feature',
        taskId: '',
        planVersion: '',
        status: 'completed',
        startedAt: new Date().toISOString(),
        featureId: props.selectedFeature.id,
        featureTitle: props.selectedFeature.title,
        taskTitle: '',
      })
    }
  }, [props.selectedFeature, props.selectionVersion])
  const { plan: featureTaskPlan } = useFeatureTaskPlan({
    featureId: selected?.featureId ?? null,
  })
  const agentsList = useFeatureAgentsList({
    selected,
    initialAgentId: props.initialAgentId,
    setSelectedAgentId,
  })
  useEffect(() => {
    const focus = (): void => composerRef.current?.focus()
    window.addEventListener(composerFocusEvent, focus)
    return () => window.removeEventListener(composerFocusEvent, focus)
  }, [])
  const { conversation, conversationError, mutateConversation } = useConversation({
    featureId: selected?.featureId ?? null,
    agentId: selected?.id === 'feature' ? selectedAgentId : null,
    runId: selected && selected.id !== 'feature' ? selected.id : null,
  })
  const conversationItems = useMemo(
    () =>
      featureConversationItems({
        turns: conversation?.history?.turns ?? [],
        hiddenIds: hiddenMessageIds,
      }).items,
    [conversation?.history, hiddenMessageIds],
  )
  const recordedUserMessages = useMemo(
    () =>
      conversationItems
        .filter((item) => item.type === 'userMessage')
        .map((item) => ({ text: conversationItemText(item) })),
    [conversationItems],
  )
  const optimistic = useOptimisticMessages({ recorded: recordedUserMessages })
  useEffect(() => {
    if (!stickToBottom.current) return
    const frame = window.requestAnimationFrame(() => {
      const element = messagesRef.current
      if (element) element.scrollTop = element.scrollHeight
    })
    return () => window.cancelAnimationFrame(frame)
  }, [conversation, optimistic.messages.length])
  useEffect(() => {
    if (!conversation?.busy) {
      setLiveStartedAt(null)
      return
    }
    setLiveStartedAt((current) => current ?? new Date().toISOString())
  }, [conversation?.busy])
  useAgentReadTracking({
    selected,
    selectedAgentId,
    conversation,
    wasAgentBusy,
  })
  useEffect(() => {
    if (!selected || !draftAgentId) {
      setMessage('')
      return
    }
    setMessage(readAgentDraft(selected.featureId, draftAgentId))
    wasAgentBusy.current = false
  }, [selected?.featureId, draftAgentId])
  const models = useAgentModelSettings()
  return {
    ...ui,
    ...sourceControlState,
    ...agentsList,
    ...models,
    selected,
    setSelected,
    draftAgentId,
    selectedAgentId,
    setSelectedAgentId,
    conversation,
    mutateConversation,
    conversationError,
    setQueuedMessages,
    setAttachments,
    queuedMessages,
    attachments,
    optimistic,
    queueReady,
    attachmentDraftError,
    queueError,
    conversationItems,
    featureTaskPlan,
    canManageAgents,
    sourceControl,
    attachmentsReady,
    runs,
    error,
    refresh,
    deliveryToast,
  }
}
