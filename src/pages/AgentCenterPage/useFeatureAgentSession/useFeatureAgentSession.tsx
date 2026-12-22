import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'
import { useFeatureRuns } from '../useFeatureRuns/useFeatureRuns'
import { featureConversationItems } from '@agent-center/modules/conversations/lib/featureConversationItems/featureConversationItems'
import { useConversationQueue } from '@agent-center/modules/conversations/lib/useConversationQueue/useConversationQueue'
import { useOptimisticMessages } from '@agent-center/modules/conversations/lib/useOptimisticMessages/useOptimisticMessages'
import { useDraftAttachments } from '@agent-center/modules/conversations/lib/useDraftAttachments/useDraftAttachments'
import { useConversation } from '@agent-center/modules/conversations/lib/useConversation/useConversation'
import {
  agentDraftKey,
  readAgentDraft,
} from '@agent-center/modules/conversations/lib/agentDrafts/agentDrafts'
import { composerFocusEvent } from '@agent-center/modules/conversations/lib/composerFocus/composerFocus'
import { conversationItemText } from '@agent-center/modules/conversations/ui/ConversationMessage/ConversationMessage'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { SwipeableToast } from '@agent-center/components/ui/SwipeableToast/SwipeableToast'
import { useSourceControlPanel } from '@agent-center/modules/sourceControl/lib/useSourceControlPanel/useSourceControlPanel'
import { useFeatureTaskPlan } from '@agent-center/utils/features/useFeatureTaskPlan/useFeatureTaskPlan'
import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'
import { apiGet, apiPost } from '@agent-center/utils/api/api/api'
import { type FeatureAgentsResponse, type ListedRun } from '../agentCenterTypes'
import { fetchFeatureAgents } from '../utils/agentCenterFormat'
import type { AgentCenterPageProps } from '../AgentCenterPage'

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

  const [message, setMessage] = useState('')

  const [mentionedFiles, setMentionedFiles] = useState<string[]>([])

  const [approvalBusy, setApprovalBusy] = useState<
    'accept' | 'acceptForSession' | 'decline' | null
  >(null)

  const [approvalError, setApprovalError] = useState<string | null>(null)

  const [questionBusy, setQuestionBusy] = useState(false)

  const typedAnswerRef = useRef<((text: string) => boolean) | null>(null)

  const [questionError, setQuestionError] = useState<string | null>(null)

  const [delivery, setDelivery] = useState('')

  useEffect(() => {
    if (!delivery) return
    const timer = window.setTimeout(() => setDelivery(''), 5000)
    return () => window.clearTimeout(timer)
  }, [delivery])

  const deliveryToast = delivery ? (
    <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
      <SwipeableToast onDismiss={() => setDelivery('')}>
        <span className='whitespace-pre-line break-words'>{delivery}</span>
      </SwipeableToast>
    </div>
  ) : null

  const [sending, setSending] = useState(false)

  const [stopping, setStopping] = useState(false)

  const queuePaused = useRef(false)

  const [queueOpen, setQueueOpen] = useState(true)

  const [changingModel, setChangingModel] = useState(false)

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

  const [agentActionError, setAgentActionError] = useState<string | null>(null)

  const [agentDialogMode, setAgentDialogMode] = useState<'manage' | null>(null)

  const [creatingAgent, setCreatingAgent] = useState(false)

  const [liveStartedAt, setLiveStartedAt] = useState<string | null>(null)

  const [savingAgent, setSavingAgent] = useState(false)

  const [agentFormError, setAgentFormError] = useState<string | null>(null)

  const [deleteAgentOpen, setDeleteAgentOpen] = useState(false)

  const sourceControlPanel = useSourceControlPanel()

  const [sourceControlBusy, setSourceControlBusy] = useState(false)

  const [sourceControlToast, setSourceControlToast] = useState<{
    ok: boolean
    text: string
    preview?: string
  } | null>(null)

  const sourceControlBasePath =
    selected?.id === 'feature' && selectedAgentId
      ? `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/source-control`
      : '/api/source-control'

  const { data: sourceControlStatus, mutate: mutateSourceControlStatus } = useSWR<{
    isRepo: boolean
    changedFiles: number
  }>(
    selected && sourceControl ? `${sourceControlBasePath}/status` : null,
    (path: string) => apiGet<{ isRepo: boolean; changedFiles: number }>({ path }),
    {
      refreshInterval: 5000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )

  useEffect(() => {
    const onChange = (): void => {
      void mutateSourceControlStatus()
    }
    window.addEventListener('source-control-changed', onChange)
    return () => window.removeEventListener('source-control-changed', onChange)
  }, [mutateSourceControlStatus])

  useEffect(() => {
    if (!sourceControlToast) return
    const timer = window.setTimeout(() => setSourceControlToast(null), 5000)
    return () => window.clearTimeout(timer)
  }, [sourceControlToast])

  const modelTriggerRef = useRef<HTMLButtonElement>(null)

  const [agentModelSettings, setAgentModelSettings] =
    useState<AgentModelSettingsView | null>(null)

  const [agentModelSettingsError, setAgentModelSettingsError] = useState<string | null>(
    null,
  )

  const fileInput = useRef<HTMLInputElement>(null)

  const composerRef = useRef<HTMLTextAreaElement>(null)

  const messagesRef = useRef<HTMLDivElement>(null)

  const stickToBottom = useRef(true)

  const [atBottom, setAtBottom] = useState(true)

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

  const agentsFeatureId = selected?.id === 'feature' ? selected.featureId : null

  const { plan: featureTaskPlan } = useFeatureTaskPlan({
    featureId: selected?.featureId ?? null,
  })

  const agentsPath = agentsFeatureId
    ? `/api/features/${encodeURIComponent(agentsFeatureId)}/chat-agents`
    : null

  const {
    data: featureAgentsData,
    error: featureAgentsRequestError,
    mutate: mutateFeatureAgents,
  } = useSWR<FeatureAgentsResponse>(agentsPath, fetchFeatureAgents, {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  })

  const featureAgents = featureAgentsData ?? null

  const agentError = featureAgentsRequestError
    ? featureAgentsRequestError instanceof Error
      ? featureAgentsRequestError.message
      : String(featureAgentsRequestError)
    : null

  useEffect(() => {
    setSelectedAgentId(null)
  }, [agentsFeatureId])

  useEffect(() => {
    if (!featureAgents) return
    setSelectedAgentId((current) => {
      if (
        props.initialAgentId &&
        featureAgents.agents.some((agent) => agent.id === props.initialAgentId)
      )
        return props.initialAgentId
      return current && featureAgents.agents.some((agent) => agent.id === current)
        ? current
        : featureAgents.activeAgentId
    })
  }, [featureAgents, props.initialAgentId])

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

  const [hiddenMessageIds, setHiddenMessageIds] = useState<string[]>([])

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

  const markAgentRead = useCallback((): void => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    void apiPost({
      path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/inbox`,
      body: { action: 'read' },
    }).catch(() => undefined)
  }, [selected, selectedAgentId])

  useEffect(() => {
    markAgentRead()
  }, [markAgentRead])

  useEffect(() => {
    if (!conversation) return
    const busy = Boolean(conversation.busy)
    if (wasAgentBusy.current && !busy) markAgentRead()
    wasAgentBusy.current = busy
  }, [conversation, markAgentRead])

  useEffect(() => {
    const onFocus = (): void => markAgentRead()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [markAgentRead])

  useEffect(() => {
    if (!selected || !draftAgentId) {
      setMessage('')
      return
    }
    setMessage(readAgentDraft(selected.featureId, draftAgentId))
    wasAgentBusy.current = false
  }, [selected?.featureId, draftAgentId])

  const refreshAgentModels = useCallback(async (): Promise<void> => {
    try {
      setAgentModelSettings(
        await apiGet<AgentModelSettingsView>({ path: '/api/agent-models' }),
      )
      setAgentModelSettingsError(null)
    } catch (failure) {
      setAgentModelSettingsError(
        failure instanceof Error ? failure.message : String(failure),
      )
    }
  }, [])

  useEffect(() => {
    void refreshAgentModels()
    const onChange = (): void => {
      void refreshAgentModels()
    }
    window.addEventListener('agent-models-changed', onChange)
    window.addEventListener('focus', onChange)
    return () => {
      window.removeEventListener('agent-models-changed', onChange)
      window.removeEventListener('focus', onChange)
    }
  }, [refreshAgentModels])
  return {
    setMessage,
    selected,
    draftAgentId,
    setMentionedFiles,
    selectedAgentId,
    conversation,
    setQuestionBusy,
    setQuestionError,
    mutateConversation,
    setApprovalBusy,
    setApprovalError,
    setQueuedMessages,
    setQueueOpen,
    setAttachments,
    composerRef,
    queuedMessages,
    stopping,
    queuePaused,
    setStopping,
    setDelivery,
    messagesRef,
    stickToBottom,
    setAtBottom,
    message,
    attachments,
    mentionedFiles,
    changingModel,
    sending,
    optimistic,
    setSending,
    agentsPath,
    mutateFeatureAgents,
    queueReady,
    agentModelSettings,
    setChangingModel,
    featureAgents,
    creatingAgent,
    setCreatingAgent,
    setAgentActionError,
    setSelectedAgentId,
    setAgentDialogMode,
    setAgentFormError,
    sourceControlBusy,
    sourceControlStatus,
    setSourceControlBusy,
    sourceControlBasePath,
    mutateSourceControlStatus,
    setSourceControlToast,
    modelTriggerRef,
    sourceControlPanel,
    fileInput,
    setSavingAgent,
    setDeleteAgentOpen,
    attachmentDraftError,
    queueError,
    setHiddenMessageIds,
    hiddenMessageIds,
    conversationItems,
    featureTaskPlan,
    liveStartedAt,
    canManageAgents,
    sourceControl,
    queueOpen,
    typedAnswerRef,
    attachmentsReady,
    questionBusy,
    questionError,
    approvalBusy,
    approvalError,
    runs,
    error,
    refresh,
    agentError,
    agentActionError,
    agentModelSettingsError,
    conversationError,
    atBottom,
    deliveryToast,
    sourceControlToast,
    agentDialogMode,
    agentFormError,
    savingAgent,
    deleteAgentOpen,
    setSelected,
  }
}
