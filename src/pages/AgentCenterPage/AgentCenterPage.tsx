import { featureChatAttachmentUrl } from '../../lib/featureChatAttachments/featureChatAttachments'
import { useConversationQueue } from '../../hooks/useConversationQueue/useConversationQueue'
import {
  conversationItemImage,
  conversationItemText,
} from '../../components/ConversationMessage/ConversationMessage'
import {
  ConversationThread,
  groupConversationItems,
  type ConversationGroup,
} from '../../components/ConversationThread/ConversationThread'
import { AgentQuestionCard } from '../../components/AgentInteractionCards/AgentInteractionCards'
import {
  useOptimisticMessages,
  type OptimisticChatMessage,
} from '../../hooks/useOptimisticMessages/useOptimisticMessages'
import { useDraftAttachments } from '../../hooks/useDraftAttachments/useDraftAttachments'
import {
  attachmentLimitError,
  attachmentsFit,
  encodeAttachments,
} from '../../lib/chatAttachments/chatAttachments'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import type { ReactNode } from 'react'
import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react'
import { Button } from '../../components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog'
import { EmptyState, ErrorState, Section, StatusBadge } from '../../components/ui/Ui'
import type { ComposerCommand } from '../../components/ComposerInput/ComposerInput'
import { FeaturePlanNotice } from '../../components/FeaturePlanNotice/FeaturePlanNotice'
import { SourceControlPanel } from '../../components/SourceControl/SourceControlPanel'
import { useSourceControlPanel } from '../../hooks/useSourceControlPanel/useSourceControlPanel'
import {
  AgentComposer,
  type ComposerQueuedMessage,
} from '../../components/AgentComposer/AgentComposer'
import { useConversation } from '../../hooks/useConversation'
import { useFeatureTaskPlan } from '../../hooks/useFeatureTaskPlan/useFeatureTaskPlan'
import { resolveAgentModel } from '../../lib/agentModels'
import {
  agentDraftKey,
  clearAgentDraft,
  readAgentDraft,
  writeAgentDraft,
} from '../../lib/agentDrafts'
import {
  composerFocusEvent,
  requestComposerFocus,
} from '../../lib/composerFocus/composerFocus'
import { writeAgentCenterParams } from '../../lib/agentFeatureUrl'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'
import { apiDelete, apiGet, apiPost } from '../../utils/api'
import {
  type FeatureAgentsResponse,
  type ListedFeature,
  type ListedRun,
} from './agentCenterTypes'
import { MergeReviewPanel } from './MergeReviewPanel/MergeReviewPanel'
import { fetchFeatureAgents } from './utils/agentCenterFormat'
import {
  AgentCenterSkeleton,
  ConversationSkeleton,
} from './AgentCenterSkeletons/AgentCenterSkeletons'

export function AgentCenterPage(props: {
  selectedFeature?: ListedFeature | null
  selectionVersion?: number
  compact?: boolean
  initialAgentId?: string | null
  initialMessage?: { id: string; text: string; files: File[] } | null
  onInitialMessageSent?: () => void
}) {
  const {
    data: runsData,
    error: runsRequestError,
    mutate: mutateRuns,
  } = useSWR<{ runs: ListedRun[] }>(
    '/api/agents',
    (path) => apiGet<{ runs: ListedRun[] }>({ path }),
    { refreshInterval: 3000, revalidateOnFocus: true },
  )
  const runs = runsData?.runs ?? null
  const error = runsRequestError
    ? runsRequestError instanceof Error
      ? runsRequestError.message
      : String(runsRequestError)
    : null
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
      <div
        role='status'
        aria-live='polite'
        className='pointer-events-auto max-w-[min(440px,calc(100vw-32px))] rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
      >
        <span className='whitespace-pre-line break-words'>{delivery}</span>
      </div>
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
    selected ? `${sourceControlBasePath}/status` : null,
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
      (conversation?.history?.turns ?? [])
        .flatMap((turn) =>
          turn.items.map((item) => ({
            ...item,
            createdAt:
              item.createdAt ??
              (turn as { createdAt?: string }).createdAt ??
              (turn as { startedAt?: string }).startedAt,
          })),
        )
        .filter(
          (item) =>
            !hiddenMessageIds.includes(item.id) &&
            ([
              'userMessage',
              'agentMessage',
              'errorMessage',
              'imageView',
              'imageGeneration',
              'commandExecution',
              'fileChange',
              'mcpToolCall',
              'webSearch',
              'reasoning',
            ].includes(item.type) ||
              Boolean(conversationItemImage(item))),
        ),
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

  const updateMessage = (value: string): void => {
    setMessage(value)
    if (selected && draftAgentId) writeAgentDraft(selected.featureId, draftAgentId, value)
  }
  const addMentionedFile = (path: string): void => {
    setMentionedFiles((current) =>
      current.includes(path) ? current : [...current, path],
    )
  }
  const removeMentionedFile = (path: string): void => {
    setMentionedFiles((current) => current.filter((item) => item !== path))
  }

  const answerQuestion = async (answer: unknown): Promise<void> => {
    if (
      !selected ||
      selected.id !== 'feature' ||
      !selectedAgentId ||
      !conversation?.question
    )
      return
    setQuestionBusy(true)
    setQuestionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/questions/${encodeURIComponent(conversation.question.id)}`,
        body: answer,
      })
      await mutateConversation()
    } catch (failure) {
      setQuestionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setQuestionBusy(false)
    }
  }
  const respondToApproval = async (
    decision: 'accept' | 'acceptForSession' | 'decline',
  ): Promise<void> => {
    if (
      !selected ||
      selected.id !== 'feature' ||
      !selectedAgentId ||
      !conversation?.approval
    )
      return
    setApprovalBusy(decision)
    setApprovalError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/approvals/${encodeURIComponent(conversation.approval.id)}`,
        body: { decision },
      })
      await mutateConversation()
    } catch (failure) {
      setApprovalError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setApprovalBusy(null)
    }
  }
  const enqueueMessage = (text: string, files: File[]): void => {
    const value = text.trim()
    if (!value && files.length === 0) return
    setQueuedMessages((current) => [
      ...current,
      {
        id: `queued-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        text: value,
        files,
      },
    ])
    setQueueOpen(true)
    setMessage('')
    if (selected && draftAgentId) clearAgentDraft(selected.featureId, draftAgentId)
    setAttachments([])
    setMentionedFiles([])
    window.setTimeout(() => composerRef.current?.focus(), 0)
  }
  const updateQueuedMessage = (id: string, text: string): void => {
    setQueuedMessages((current) =>
      current.map((item) => (item.id === id ? { ...item, text } : item)),
    )
  }
  const removeQueuedMessage = (id: string): void =>
    setQueuedMessages((current) => current.filter((item) => item.id !== id))
  const sendQueuedNow = (message: ComposerQueuedMessage): void => {
    setQueuedMessages((current) => current.filter((item) => item.id !== message.id))
    void send({ text: message.text, files: message.files, force: true })
  }
  const steerQueuedMessages = async (): Promise<void> => {
    if (queuedMessages.length === 0) return
    const batch = queuedMessages
    setQueuedMessages([])
    for (const message of batch)
      await send({ text: message.text, files: message.files, force: true })
  }
  const stopAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId || stopping) return
    queuePaused.current = true
    setStopping(true)
    setDelivery('')
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/stop`,
        body: {},
      })
      await mutateConversation()
    } catch (failure) {
      setDelivery(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setStopping(false)
      window.setTimeout(() => composerRef.current?.focus(), 0)
    }
  }
  const handleMessagesScroll = (): void => {
    const element = messagesRef.current
    if (!element) return
    const bottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    stickToBottom.current = bottom
    setAtBottom(bottom)
  }
  const scrollToLatest = (): void => {
    stickToBottom.current = true
    setAtBottom(true)
    const element = messagesRef.current
    if (element) element.scrollTop = element.scrollHeight
    window.setTimeout(() => composerRef.current?.focus(), 0)
  }
  const send = async (override?: {
    text: string
    files?: File[]
    force?: boolean
  }): Promise<void> => {
    const text = (override?.text ?? message).trim()
    const filesToSend = override?.files ?? attachments
    const mentions = override ? [] : mentionedFiles
    if (
      !selected ||
      !conversation ||
      changingModel ||
      (selected.id === 'feature' && !selectedAgentId) ||
      (!text && filesToSend.length === 0 && mentions.length === 0)
    )
      return
    const outgoing = [text, ...mentions.map((path) => `@${path}`)]
      .filter(Boolean)
      .join(' ')
    stickToBottom.current = true
    queuePaused.current = false
    if (!override?.force && (sending || conversation.busy)) {
      enqueueMessage(outgoing, filesToSend)
      return
    }
    const optimisticId = optimistic.append({
      text: outgoing,
      files: filesToSend,
    })
    if (!override) {
      setMessage('')
      if (draftAgentId) clearAgentDraft(selected.featureId, draftAgentId)
      setAttachments([])
      setMentionedFiles([])
    }
    setDelivery('')
    setSending(true)
    try {
      const { attachments: files } = await encodeAttachments({
        files: filesToSend,
      })
      await apiPost({
        path:
          selected.id === 'feature'
            ? `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId ?? '')}/messages`
            : `/api/features/${encodeURIComponent(selected.featureId)}/agents/${selected.id}/messages`,
        body: { message: outgoing, attachments: files },
      })
      await mutateConversation()
    } catch (failure) {
      optimistic.markFailed(
        optimisticId,
        failure instanceof Error ? failure.message : String(failure),
      )
    } finally {
      setSending(false)
      if (agentsPath) void mutateFeatureAgents()
      window.setTimeout(() => composerRef.current?.focus(), 0)
    }
  }
  const initialMessageSent = useRef<string | null>(null)
  useEffect(() => {
    if (
      !props.initialMessage ||
      !conversation ||
      sending ||
      initialMessageSent.current === props.initialMessage.id
    )
      return
    initialMessageSent.current = props.initialMessage.id
    void send({
      text: props.initialMessage.text,
      files: props.initialMessage.files,
    }).finally(() => props.onInitialMessageSent?.())
  }, [props.initialMessage, conversation, sending])
  useEffect(() => {
    if (
      !queueReady ||
      !conversation ||
      conversation.busy ||
      sending ||
      queuePaused.current ||
      queuedMessages.length === 0
    )
      return
    const [next] = queuedMessages
    setQueuedMessages((current) => current.filter((item) => item.id !== next.id))
    void send({ text: next.text, files: next.files })
  }, [conversation?.busy, sending, queuedMessages.length])
  const enabledModels: AgentModelSummary[] =
    agentModelSettings?.models.filter((model) => model.enabled) ?? []
  const activeModel = resolveAgentModel({
    models: enabledModels,
    defaultModelId: agentModelSettings?.defaultModelId ?? '',
    id: conversation?.model,
  })
  const activeRuntime = activeModel?.runtime ?? conversation?.runtime ?? 'codex'
  const changeModel = async (modelId: string): Promise<void> => {
    if (
      selected?.id !== 'feature' ||
      !selectedAgentId ||
      !conversation ||
      changingModel ||
      modelId === conversation.model ||
      !enabledModels.some((model) => model.id === modelId)
    )
      return
    const target = enabledModels.find((model) => model.id === modelId)
    const label = target?.label ?? modelId
    setChangingModel(true)
    setDelivery(`Handing off the conversation to ${label}…`)
    try {
      const result = await apiPost<{ handedOff?: boolean }>({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/model`,
        body: { model: modelId },
      })
      await mutateConversation()
      void mutateFeatureAgents()
      setDelivery(
        result.handedOff
          ? `Conversation handed off to ${label}.`
          : `Model changed to ${label}.`,
      )
    } catch (failure) {
      await mutateConversation()
      setDelivery(
        `Could not hand off the conversation: ${failure instanceof Error ? failure.message : String(failure)}`,
      )
    } finally {
      setChangingModel(false)
    }
  }
  const selectedAgent = featureAgents?.agents.find(
    (agent) => agent.id === selectedAgentId,
  )
  const agentPath = (suffix = ''): string =>
    `/api/features/${encodeURIComponent(selected?.featureId ?? '')}/chat-agents${suffix}`
  const createAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || creatingAgent) return
    setCreatingAgent(true)
    setAgentActionError(null)
    try {
      const result = await apiPost<FeatureAgentsResponse>({
        path: agentPath(),
        body: { name: 'New agent' },
      })
      await mutateFeatureAgents(result, { revalidate: false })
      setSelectedAgentId(result.activeAgentId)
      requestComposerFocus()
      setMessage('')
      setMentionedFiles([])
      setDelivery('')
    } catch (failure) {
      setAgentActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreatingAgent(false)
    }
  }
  const openManageAgent = (): void => {
    if (!selectedAgent) return
    setAgentDialogMode('manage')
    setAgentFormError(null)
  }
  useEffect(() => {
    const manage = (): void => openManageAgent()
    window.addEventListener('ac:manage-agent', manage)
    return () => window.removeEventListener('ac:manage-agent', manage)
  }, [openManageAgent])
  const changeEffort = async (effort: string): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    setAgentActionError(null)
    try {
      await mutateFeatureAgents(
        await apiPost<FeatureAgentsResponse>({
          path: agentPath(`/${selectedAgentId}/effort`),
          body: { effort },
        }),
        { revalidate: false },
      )
    } catch (failure) {
      setAgentActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const generatePushCommit = async (): Promise<void> => {
    if (sourceControlBusy || !sourceControlStatus?.changedFiles) return
    setSourceControlBusy(true)
    let generatedMessage = ''
    try {
      const generated = await apiPost<{ message: string }>({
        path: `${sourceControlBasePath}/generate-message`,
        body: {},
      })
      generatedMessage = generated.message
      await apiPost({
        path: `${sourceControlBasePath}/commit`,
        body: { message: generated.message },
      })
      await apiPost({ path: `${sourceControlBasePath}/push`, body: {} })
      await mutateSourceControlStatus()
      setSourceControlToast({
        ok: true,
        text: 'Committed and pushed.',
        preview: generated.message,
      })
    } catch (failure) {
      setSourceControlToast({
        ok: false,
        text: failure instanceof Error ? failure.message : String(failure),
        ...(generatedMessage ? { preview: generatedMessage } : {}),
      })
    } finally {
      setSourceControlBusy(false)
    }
  }
  const runComposerCommand = (command: ComposerCommand): void => {
    if (!selected) return
    if (command === 'model') {
      modelTriggerRef.current?.click()
      return
    }
    if (command === 'source-control') {
      sourceControlPanel.open()
      return
    }
    if (command === 'new-agent') {
      void createAgent()
      return
    }
    if (command === 'attach') {
      fileInput.current?.click()
      return
    }
    if (command === 'clear') {
      updateMessage('')
      setMentionedFiles([])
      if (draftAgentId) clearAgentDraft(selected.featureId, draftAgentId)
      return
    }
    if (command === 'settings') {
      window.location.hash = '#/agent-center/settings/general'
      return
    }
    if (command === 'feature') {
      window.location.hash = `#/features/${encodeURIComponent(selected.featureId)}/summary`
      return
    }
    if (command === 'review') {
      updateMessage(
        'Review the current changes in this feature. Report correctness issues, risks, missing tests, and concrete fixes.',
      )
      window.setTimeout(() => composerRef.current?.focus(), 0)
      return
    }
    if (command === 'plan') {
      updateMessage(
        'Break this work into a step-by-step implementation plan with file-level changes, risks, and verification steps.',
      )
      window.setTimeout(() => composerRef.current?.focus(), 0)
      return
    }
    if (command === 'summarize') {
      updateMessage(
        'Summarize the current state of this feature: what is done, open decisions, blockers, and the next actions.',
      )
      window.setTimeout(() => composerRef.current?.focus(), 0)
    }
  }
  const removeAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    setSavingAgent(true)
    setAgentFormError(null)
    try {
      const result = await apiDelete<FeatureAgentsResponse>({
        path: agentPath(`/${selectedAgentId}`),
        body: {},
      })
      await mutateFeatureAgents(result, { revalidate: false })
      setDeleteAgentOpen(false)
      setSelectedAgentId(null)
      writeAgentCenterParams({ agentId: null }, { replace: true })
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      setMessage('')
      setAttachments([])
      setMentionedFiles([])
      setDelivery('')
    } catch (failure) {
      setAgentFormError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingAgent(false)
    }
  }
  useEffect(() => {
    if (attachmentDraftError || queueError)
      setDelivery(attachmentDraftError || queueError || '')
  }, [attachmentDraftError, queueError])
  const isFeatureConversation = selected?.id === 'feature'
  const canCompose =
    !changingModel &&
    conversation !== undefined &&
    (isFeatureConversation
      ? Boolean(selectedAgentId) &&
        Boolean(activeModel) &&
        // Per-turn runtimes start a session on the first message.
        (activeRuntime === 'dsh' ||
          activeRuntime === 'claude' ||
          Boolean(conversation.run.threadId))
      : Boolean(conversation.run.threadId))
  const imageFeatureId = selected?.featureId ?? ''
  const imageAgentId =
    selected?.id === 'feature'
      ? selectedAgentId
      : (selected?.agentId ?? conversation?.agent?.id ?? null)
  const addAttachments = (files: File[]): void => {
    if (!attachmentsFit({ files: [...attachments, ...files] })) {
      setDelivery(attachmentLimitError)
      return
    }
    setAttachments((current) => [...current, ...files])
  }
  const editMessage = async (
    text: string,
    attachmentNames: string[] = [],
  ): Promise<void> => {
    setMessage(text)
    if (selected && draftAgentId) writeAgentDraft(selected.featureId, draftAgentId, text)
    window.setTimeout(() => composerRef.current?.focus(), 0)
    if (!selected || attachmentNames.length === 0) return
    try {
      const files = (
        await Promise.all(
          attachmentNames.slice(0, 5).map(async (name) => {
            const attachment = featureChatAttachmentUrl({
              featureId: selected.featureId,
              token: name,
            })
            const response = await fetch(attachment.url)
            if (!response.ok) return null
            const blob = await response.blob()
            return new File([blob], attachment.name, {
              type: blob.type || 'application/octet-stream',
            })
          }),
        )
      ).filter((file): file is File => Boolean(file))
      if (files.length > 0) addAttachments(files)
    } catch {
      /* missing attachments are ignored */
    }
  }
  const retryMessage = async (text: string, attachmentNames: string[]): Promise<void> => {
    if (!selected) return
    let files: File[] = []
    if (attachmentNames.length > 0) {
      try {
        files = (
          await Promise.all(
            attachmentNames.slice(0, 5).map(async (name) => {
              const attachment = featureChatAttachmentUrl({
                featureId: selected.featureId,
                token: name,
              })
              const response = await fetch(attachment.url)
              if (!response.ok) throw new Error(`Could not load ${attachment.name}.`)
              const blob = await response.blob()
              return new File([blob], attachment.name, {
                type: blob.type || 'application/octet-stream',
              })
            }),
          )
        ).filter((file): file is File => Boolean(file))
      } catch (error) {
        setDelivery(error instanceof Error ? error.message : String(error))
        return
      }
    }
    await send({ text, files, force: true })
  }
  const regenerate = (): void => {
    const last = (conversation?.history?.turns ?? [])
      .flatMap((turn) =>
        turn.items.map((item) => ({
          ...item,
          createdAt:
            item.createdAt ??
            (turn as { createdAt?: string }).createdAt ??
            (turn as { startedAt?: string }).startedAt,
        })),
      )
      .filter((item) => item.type === 'userMessage')
      .at(-1)
    const text =
      last?.text ??
      last?.content
        ?.filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('\n') ??
      ''
    if (text) void send({ text, force: true })
  }
  const deleteMessage = (id: string): void =>
    setHiddenMessageIds((current) => [...new Set([...current, id])])
  const deleteOptimistic = (id: string): void => optimistic.remove(id)
  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get('message')
    if (!target) return
    const element = document.getElementById(`message-${target}`)
    if (element) element.scrollIntoView({ block: 'center' })
  }, [conversation?.history, hiddenMessageIds])
  const retryOptimistic = (item: OptimisticChatMessage): void => {
    optimistic.remove(item.id)
    void send({ text: item.text, files: item.files, force: true })
  }
  const copyTranscript = async (): Promise<void> => {
    const lines = (conversation?.history?.turns ?? [])
      .flatMap((turn) =>
        turn.items.map((item) => ({
          ...item,
          createdAt:
            item.createdAt ??
            (turn as { createdAt?: string }).createdAt ??
            (turn as { startedAt?: string }).startedAt,
        })),
      )
      .map((item) => {
        if (!['userMessage', 'agentMessage', 'errorMessage'].includes(item.type))
          return ''
        const text =
          item.text ??
          item.content
            ?.filter((part) => part.type === 'text')
            .map((part) => part.text ?? '')
            .join('\n') ??
          ''
        if (!text.trim()) return ''
        return `${item.type === 'userMessage' ? 'You' : item.type === 'errorMessage' ? 'Error' : 'Agent'}: ${text.trim()}`
      })
      .filter(Boolean)
    if (lines.length === 0) {
      setDelivery('No messages to copy yet.')
      return
    }
    await navigator.clipboard?.writeText(lines.join('\n\n'))
    setDelivery('Transcript copied.')
  }
  const conversationGroups: ConversationGroup[] = useMemo(
    () => groupConversationItems(conversationItems),
    [conversationItems],
  )

  const lastGroup = conversationGroups[conversationGroups.length - 1]
  // A pinned task list keeps the working line below it, not above the activity group.
  const workingInActivity = Boolean(
    !featureTaskPlan &&
    conversation?.busy &&
    !conversation.question &&
    !conversation.approval &&
    lastGroup &&
    'activity' in lastGroup,
  )
  const workingStartedAt =
    selectedAgent?.workingSince ??
    liveStartedAt ??
    (selected?.id !== 'feature' ? conversation?.run.startedAt : undefined)

  const composerProps = {
    value: message,
    onChange: updateMessage,
    onCommand: runComposerCommand,
    mentionedFiles,
    onMentionFile: addMentionedFile,
    onRemoveMention: removeMentionedFile,
    attachments,
    onAddAttachments: addAttachments,
    onRemoveAttachment: (index: number) =>
      setAttachments((current) => current.filter((_, item) => item !== index)),
    onReplaceAttachment: (index: number, file: File) => {
      const next = attachments.map((item, itemIndex) =>
        itemIndex === index ? file : item,
      )
      if (!attachmentsFit({ files: next })) {
        setDelivery(attachmentLimitError)
        return
      }
      setDelivery('')
      setAttachments(next)
    },
    model:
      conversation && agentModelSettings && isFeatureConversation
        ? {
            settings: agentModelSettings,
            modelId: conversation.model,
            effort: selectedAgent?.reasoningEffort ?? 'medium',
            disabled: sending || changingModel,
            triggerRef: modelTriggerRef,
            onChange: (modelId: string) => void changeModel(modelId),
            onEffortChange: (effort: string) => void changeEffort(effort),
          }
        : null,
    sourceControl: isFeatureConversation
      ? {
          visible: true,
          busy: sourceControlBusy,
          changedFiles: sourceControlStatus?.changedFiles,
          onOpen: () => sourceControlPanel.open(),
          onRefresh: () => void mutateSourceControlStatus(),
          onGeneratePush: () => void generatePushCommit(),
        }
      : null,
    queued: {
      messages: queuedMessages,
      open: queueOpen,
      disabled: sending,
      onToggle: () => setQueueOpen((open) => !open),
      onUpdate: updateQueuedMessage,
      onDelete: removeQueuedMessage,
      onSend: sendQueuedNow,
      onSendAll: () => void steerQueuedMessages(),
      onSteer: () => void steerQueuedMessages(),
    },
    onSend: () => {
      // While a question is open, what is typed answers it.
      if (conversation?.question && typedAnswerRef.current && message.trim()) {
        typedAnswerRef.current(message.trim())
        updateMessage('')
        return
      }
      void send()
    },
    sendDisabled:
      !(conversation?.question && message.trim() && canCompose) &&
      (!queueReady ||
        !attachmentsReady ||
        !canCompose ||
        sending ||
        (!message.trim() && attachments.length === 0 && mentionedFiles.length === 0)),
    composerDisabled: !canCompose || !attachmentsReady,
    sending,
    stopAvailable: isFeatureConversation && (Boolean(conversation?.busy) || sending),
    stopping,
    onStop: () => void stopAgent(),
    autoFocus: true,
    textareaRef: composerRef,
    fileInputRef: fileInput,
    ariaLabel: 'Message agent',
    placeholder: conversation?.question
      ? 'Type your own answer…'
      : 'Ask anything. @ files, $ skills, / commands',
    maxLength: 12000,
  }
  const questionCard = conversation?.question ? (
    <div className='-m-[3px] max-h-[45vh] min-h-0 shrink-0 overflow-y-auto p-[3px]'>
      <AgentQuestionCard
        key={conversation.question.id}
        question={conversation.question}
        busy={questionBusy}
        error={questionError}
        onAnswer={(answer) => void answerQuestion(answer)}
        typedAnswerRef={typedAnswerRef}
        autoFocus
      />
    </div>
  ) : null
  const threadActions = {
    featureId: imageFeatureId,
    agentId: imageAgentId,
    onEditMessage: editMessage,
    onRetryMessage: (text: string, attachmentNames: string[]) =>
      void retryMessage(text, attachmentNames),
    onRegenerate: regenerate,
    onDeleteMessage: deleteMessage,
    onOpenChanges: sourceControlPanel.open,
  }
  const threadBanners = (
    <>
      {conversation?.run.error ? (
        <p role='alert' className='text-sm text-destructive'>
          {conversation.run.error}
        </p>
      ) : null}
      {conversation?.historyError ? (
        <p role='alert' className='text-sm text-destructive'>
          History unavailable: {conversation.historyError}
        </p>
      ) : null}
      {conversation?.runtimeError ? (
        <p role='alert' className='text-sm text-destructive'>
          {conversation.runtimeError}
        </p>
      ) : null}
      {selected ? <FeaturePlanNotice featureId={selected.featureId} /> : null}
    </>
  )
  const conversationThread = (options: {
    compact: boolean
    className: string
    before?: ReactNode
  }): ReactNode => (
    <ConversationThread
      compact={options.compact}
      className={options.className}
      groups={conversationGroups}
      actions={threadActions}
      optimisticMessages={optimistic.messages}
      optimisticActions={{
        onRetry: retryOptimistic,
        onDelete: deleteOptimistic,
      }}
      activityWorking={{
        active: workingInActivity,
        startedAt: workingStartedAt,
      }}
      working={{
        active: Boolean(conversation?.busy) && !workingInActivity,
        startedAt: workingStartedAt,
      }}
      plan={featureTaskPlan}
      question={conversation?.question ?? null}
      approval={
        conversation?.approval
          ? {
              value: conversation.approval,
              busy: approvalBusy,
              error: approvalError,
              onRespond: (decision) => void respondToApproval(decision),
            }
          : null
      }
      scrollRef={messagesRef}
      onScroll={handleMessagesScroll}
      ariaLabel='Conversation messages'
      announce
      before={
        options.before ? (
          <>
            {options.before}
            {threadBanners}
          </>
        ) : (
          threadBanners
        )
      }
    />
  )
  if (!props.compact && !runs && error)
    return <ErrorState message={error} onRetry={() => void refresh()} />
  if (!props.compact && !runs) return <AgentCenterSkeleton />
  if (props.compact && selected)
    return (
      <>
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          {agentError || agentActionError ? (
            <div className='border-b border-border pb-2.5'>
              <p role='alert' className='text-xs text-destructive'>
                Agents unavailable: {agentError ?? agentActionError}
              </p>
            </div>
          ) : null}
          {agentModelSettingsError ? (
            <p role='alert' className='text-xs text-destructive'>
              Provider settings unavailable: {agentModelSettingsError}
            </p>
          ) : null}
          {agentModelSettings && enabledModels.length === 0 ? (
            <p className='text-xs text-muted-foreground'>
              No models are enabled.{' '}
              <a
                className='underline underline-offset-2'
                href='#/agent-center/settings/general'
              >
                Open provider settings
              </a>
              .
            </p>
          ) : null}
          {selected && selected.id === 'feature' && selectedAgentId ? (
            <MergeReviewPanel featureId={selected.featureId} agentId={selectedAgentId} />
          ) : null}
          {!conversation && conversationError ? (
            <p role='alert' className='text-sm text-destructive'>
              Unable to open the agent: {conversationError}
            </p>
          ) : !conversation ? (
            <ConversationSkeleton />
          ) : (
            <>
              {conversationThread({
                compact: true,
                className: 'min-h-0 flex-1 gap-4 overflow-x-hidden overflow-y-auto py-1',
                before:
                  props.initialMessage && !initialMessageSent.current ? (
                    <div className='ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'>
                      <span className='sr-only'>You: </span>
                      <p className='whitespace-pre-wrap break-words'>
                        {props.initialMessage.text || 'Attached files'}
                      </p>
                      {props.initialMessage.files.length ? (
                        <p className='mt-1 text-[11px] opacity-70'>
                          {props.initialMessage.files.map((file) => file.name).join(', ')}
                        </p>
                      ) : null}
                    </div>
                  ) : null,
              })}
              <div className='flex flex-col gap-2'>
                {!atBottom ? (
                  <div className='flex justify-center'>
                    <Button
                      type='button'
                      size='sm'
                      variant='outline'
                      className='rounded-full shadow-sm'
                      onClick={scrollToLatest}
                    >
                      Jump to latest
                    </Button>
                  </div>
                ) : null}
                {questionCard}
                <AgentComposer variant='compact' {...composerProps} />
              </div>
            </>
          )}
        </div>
        {deliveryToast}
        {sourceControlToast ? (
          <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
            <div
              role='status'
              aria-live='polite'
              className='pointer-events-auto flex max-w-[min(440px,calc(100vw-32px))] cursor-pointer items-start gap-2 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
              onClick={() => setSourceControlToast(null)}
            >
              {sourceControlToast.ok ? (
                <CircleCheckIcon
                  aria-hidden='true'
                  className='mt-0.5 size-3.5 shrink-0 text-success'
                />
              ) : (
                <CircleAlertIcon
                  aria-hidden='true'
                  className='mt-0.5 size-3.5 shrink-0 text-destructive'
                />
              )}
              <div className='flex min-w-0 flex-col gap-0.5'>
                <span className='whitespace-pre-line break-words'>
                  {sourceControlToast.text}
                </span>
                {sourceControlToast.preview ? (
                  <span
                    className='max-w-full truncate text-[11px] text-muted-foreground'
                    title={sourceControlToast.preview}
                  >
                    {sourceControlToast.preview}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        <SourceControlPanel
          {...sourceControlPanel.props}
          basePath={sourceControlBasePath}
        />
        <Dialog
          open={agentDialogMode !== null}
          onOpenChange={(open) => {
            if (!open) setAgentDialogMode(null)
          }}
        >
          <DialogContent className='max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-md'>
            <DialogHeader>
              <DialogTitle>Agent details</DialogTitle>
              <DialogDescription>
                Copy the transcript or remove this agent. Rename it from its sidebar row.
              </DialogDescription>
              {selectedAgent?.worktreeBranch ? (
                <p className='text-xs text-muted-foreground'>
                  Worktree{' '}
                  <code className='rounded-lg bg-muted px-1 py-0.5 text-[11px]'>
                    {selectedAgent.worktreeBranch}
                  </code>
                </p>
              ) : null}
            </DialogHeader>
            {agentFormError ? (
              <p role='alert' className='text-sm text-destructive'>
                {agentFormError}
              </p>
            ) : null}
            <DialogFooter className='sm:justify-between'>
              <div className='flex gap-2'>
                <Button
                  type='button'
                  variant='outline'
                  disabled={!conversation}
                  onClick={() => void copyTranscript()}
                >
                  Copy transcript
                </Button>
                <Button
                  type='button'
                  variant='destructive'
                  disabled={savingAgent}
                  onClick={() => {
                    setAgentDialogMode(null)
                    setAgentFormError(null)
                    setDeleteAgentOpen(true)
                  }}
                >
                  Delete agent
                </Button>
              </div>
              <Button
                variant='outline'
                disabled={savingAgent}
                onClick={() => setAgentDialogMode(null)}
              >
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <AlertDialog open={deleteAgentOpen} onOpenChange={setDeleteAgentOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Delete {selectedAgent?.name ?? 'this agent'}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This removes the agent and its chat history from Agent Center. Existing
                task-run history stays available.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {agentFormError ? (
              <p role='alert' className='text-sm text-destructive'>
                {agentFormError}
              </p>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={savingAgent}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={savingAgent}
                onClick={() => void removeAgent()}
              >
                {savingAgent ? 'Deleting…' : 'Delete agent'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    )
  if (!runs) return <AgentCenterSkeleton />
  return (
    <div className='flex flex-col gap-6'>
      {!props.compact ? (
        <header className='flex items-start justify-between gap-3'>
          <div>
            <h1 className='text-3xl font-medium'>Agents</h1>
            <p className='text-sm text-muted-foreground'>
              Feature agents and their conversations
            </p>
          </div>
          <Button asChild variant='outline' size='sm'>
            <a href='#/agent-center/settings/general'>Provider settings</a>
          </Button>
        </header>
      ) : null}
      {error ? <ErrorState message={error} onRetry={() => void refresh()} /> : null}
      {runs.length === 0 && !selected ? (
        <EmptyState
          title='Select a feature'
          body='Open Agents to choose a feature conversation.'
        />
      ) : (
        <div
          className={props.compact ? 'flex flex-col gap-4' : 'grid gap-4 lg:grid-cols-2'}
        >
          {!props.compact ? (
            <Section title='Runs'>
              {runs.length === 0 ? (
                <p className='text-sm text-muted-foreground'>No task runs yet.</p>
              ) : (
                <div className='flex flex-col gap-2'>
                  {runs.map((run) => (
                    <Button
                      key={run.id}
                      variant={selected?.id === run.id ? 'secondary' : 'outline'}
                      className='h-auto justify-between gap-3 py-3 text-left'
                      onClick={() => setSelected(run)}
                    >
                      <span className='flex flex-col'>
                        <span>
                          {run.featureTitle} · {run.taskId}
                        </span>
                        <span className='text-xs text-muted-foreground'>
                          {run.taskTitle} · {new Date(run.startedAt).toLocaleString()}
                        </span>
                      </span>
                      <StatusBadge status={run.status} />
                    </Button>
                  ))}
                </div>
              )}
            </Section>
          ) : null}
          <Section
            title={
              selected
                ? `${selected.featureTitle}${selected.taskId ? ` · ${selected.taskId}` : ''}`
                : 'Conversation'
            }
          >
            {!selected ? (
              <p className='text-sm text-muted-foreground'>
                Select a run to see its conversation.
              </p>
            ) : !conversation && conversationError ? (
              <p role='alert' className='text-sm text-destructive'>
                Unable to open the agent: {conversationError}
              </p>
            ) : !conversation ? (
              <ConversationSkeleton />
            ) : (
              <div className='flex flex-col gap-4'>
                {props.compact ? (
                  <div className='flex flex-col gap-1 text-xs text-muted-foreground'>
                    <span>
                      {conversation.historyError || conversation.runtimeError
                        ? 'Agent unavailable'
                        : conversation.approval
                          ? 'Waiting for approval'
                          : conversation.busy
                            ? 'Agent responding'
                            : 'Agent available'}
                    </span>
                    {conversation.run.taskId ? (
                      <span>
                        Task: {conversation.run.taskId} · {conversation.run.status}
                      </span>
                    ) : (
                      <span>No task run yet</span>
                    )}
                    <a
                      className='w-fit underline'
                      href={`#/features/${encodeURIComponent(selected.featureId)}/summary`}
                    >
                      Open feature
                    </a>
                  </div>
                ) : null}
                {selected.taskId ? (
                  <a
                    className='text-sm underline'
                    href={`#/features/${encodeURIComponent(selected.featureId)}/tasks?task=${encodeURIComponent(selected.taskId)}`}
                  >
                    Open task
                  </a>
                ) : null}
                {selected.taskId ? (
                  <div className='flex flex-wrap items-center gap-2'>
                    <StatusBadge status={conversation.run.status} />
                    <span className='text-xs text-muted-foreground'>
                      Started {new Date(conversation.run.startedAt).toLocaleString()}
                      {conversation.run.finishedAt
                        ? ` · Finished ${new Date(conversation.run.finishedAt).toLocaleString()}`
                        : ''}
                    </span>
                  </div>
                ) : null}
                {conversationThread({
                  compact: false,
                  className: 'max-h-96 overflow-auto',
                })}
                {!atBottom ? (
                  <div className='flex justify-center'>
                    <Button
                      type='button'
                      size='sm'
                      variant='outline'
                      className='rounded-full shadow-sm'
                      onClick={scrollToLatest}
                    >
                      Jump to latest
                    </Button>
                  </div>
                ) : null}
                {questionCard}
                <AgentComposer variant='full' {...composerProps} />
              </div>
            )}
          </Section>
        </div>
      )}
      {deliveryToast}
      {sourceControlToast ? (
        <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
          <div
            role='status'
            aria-live='polite'
            className='pointer-events-auto flex max-w-[min(440px,calc(100vw-32px))] cursor-pointer items-start gap-2 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
            onClick={() => setSourceControlToast(null)}
          >
            {sourceControlToast.ok ? (
              <CircleCheckIcon
                aria-hidden='true'
                className='mt-0.5 size-3.5 shrink-0 text-success'
              />
            ) : (
              <CircleAlertIcon
                aria-hidden='true'
                className='mt-0.5 size-3.5 shrink-0 text-destructive'
              />
            )}
            <div className='flex min-w-0 flex-col gap-0.5'>
              <span className='whitespace-pre-line break-words'>
                {sourceControlToast.text}
              </span>
              {sourceControlToast.preview ? (
                <span
                  className='max-w-full truncate text-[11px] text-muted-foreground'
                  title={sourceControlToast.preview}
                >
                  {sourceControlToast.preview}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <SourceControlPanel
        {...sourceControlPanel.props}
        basePath={sourceControlBasePath}
      />
    </div>
  )
}
