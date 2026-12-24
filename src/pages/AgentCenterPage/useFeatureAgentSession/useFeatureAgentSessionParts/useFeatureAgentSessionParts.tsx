import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import useSWR from 'swr'
import { SwipeableToast } from '../../../../components/ui/SwipeableToast/SwipeableToast'
import { useSourceControlPanel } from '../../../../modules/sourceControl/lib/useSourceControlPanel/useSourceControlPanel'
import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import { apiGet, apiPost } from '../../../../utils/api/api/api'
import type { FeatureAgentsResponse, ListedRun } from '../../agentCenterTypes'
import { fetchFeatureAgents } from '../../utils/agentCenterFormat'

/** The composer, approval, question and agent-dialog state of the session. */
export function useSessionUiState() {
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
  const [sending, setSending] = useState(false)
  const [stopping, setStopping] = useState(false)
  const queuePaused = useRef(false)
  const [queueOpen, setQueueOpen] = useState(true)
  const [changingModel, setChangingModel] = useState(false)
  const [agentActionError, setAgentActionError] = useState<string | null>(null)
  const [agentDialogMode, setAgentDialogMode] = useState<'manage' | null>(null)
  const [creatingAgent, setCreatingAgent] = useState(false)
  const [liveStartedAt, setLiveStartedAt] = useState<string | null>(null)
  const [savingAgent, setSavingAgent] = useState(false)
  const [agentFormError, setAgentFormError] = useState<string | null>(null)
  const [deleteAgentOpen, setDeleteAgentOpen] = useState(false)
  const modelTriggerRef = useRef<HTMLButtonElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const [atBottom, setAtBottom] = useState(true)
  const [hiddenMessageIds, setHiddenMessageIds] = useState<string[]>([])
  return {
    message,
    setMessage,
    mentionedFiles,
    setMentionedFiles,
    approvalBusy,
    setApprovalBusy,
    approvalError,
    setApprovalError,
    questionBusy,
    setQuestionBusy,
    typedAnswerRef,
    questionError,
    setQuestionError,
    delivery,
    setDelivery,
    sending,
    setSending,
    stopping,
    setStopping,
    queuePaused,
    queueOpen,
    setQueueOpen,
    changingModel,
    setChangingModel,
    agentActionError,
    setAgentActionError,
    agentDialogMode,
    setAgentDialogMode,
    creatingAgent,
    setCreatingAgent,
    liveStartedAt,
    setLiveStartedAt,
    savingAgent,
    setSavingAgent,
    agentFormError,
    setAgentFormError,
    deleteAgentOpen,
    setDeleteAgentOpen,
    modelTriggerRef,
    fileInput,
    composerRef,
    messagesRef,
    stickToBottom,
    atBottom,
    setAtBottom,
    hiddenMessageIds,
    setHiddenMessageIds,
  }
}

/** A delivery notice that dismisses itself after five seconds. */
export function useDeliveryToast(props: {
  delivery: string
  setDelivery: (delivery: string) => void
}) {
  const { delivery, setDelivery } = props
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
  return { deliveryToast }
}

/** The source control status of the agent's checkout, refreshed while the panel is open. */
export function useSessionSourceControl(props: {
  selected: ListedRun | null
  selectedAgentId: string | null
  sourceControl: boolean
}) {
  const { selected, selectedAgentId, sourceControl } = props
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
  return {
    sourceControlPanel,
    sourceControlBusy,
    setSourceControlBusy,
    sourceControlToast,
    setSourceControlToast,
    sourceControlBasePath,
    sourceControlStatus,
    mutateSourceControlStatus,
  }
}

/** The open feature's agents, keeping the selected agent valid as the list changes. */
export function useFeatureAgentsList(props: {
  selected: ListedRun | null
  initialAgentId?: string | null
  setSelectedAgentId: (update: (current: string | null) => string | null) => void
}) {
  const { selected, setSelectedAgentId } = props
  const agentsFeatureId = selected?.id === 'feature' ? selected.featureId : null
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
    setSelectedAgentId(() => null)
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
  return { agentsFeatureId, agentsPath, featureAgents, agentError, mutateFeatureAgents }
}

/** Marks the agent's inbox read when it is opened, finishes a turn, or the window regains focus. */
export function useAgentReadTracking(props: {
  selected: ListedRun | null
  selectedAgentId: string | null
  conversation: { busy?: boolean } | null | undefined
  wasAgentBusy: MutableRefObject<boolean>
}) {
  const { selected, selectedAgentId, wasAgentBusy } = props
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

  const { conversation } = props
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
}

/** The model settings, reloaded when they change or the window regains focus. */
export function useAgentModelSettings() {
  const [agentModelSettings, setAgentModelSettings] =
    useState<AgentModelSettingsView | null>(null)
  const [agentModelSettingsError, setAgentModelSettingsError] = useState<string | null>(
    null,
  )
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
  return { agentModelSettings, agentModelSettingsError }
}
