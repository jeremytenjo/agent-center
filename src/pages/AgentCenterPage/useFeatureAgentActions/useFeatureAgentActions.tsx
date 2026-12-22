import { encodeAttachments } from '@agent-center/modules/conversations/core/chatAttachments/chatAttachments'
import { useEffect, useRef } from 'react'
import type { ComposerCommand } from '@agent-center/modules/conversations/ui/ComposerInput/ComposerInput'
import { type ComposerQueuedMessage } from '@agent-center/modules/conversations/lib/useConversationQueue/useConversationQueue'
import {
  clearAgentDraft,
  writeAgentDraft,
} from '@agent-center/modules/conversations/lib/agentDrafts/agentDrafts'
import { requestComposerFocus } from '@agent-center/modules/conversations/lib/composerFocus/composerFocus'
import { resolveAgentModel } from '@agent-center/modules/providers/core/agentModels/agentModels'
import { writeAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import type { AgentModelSummary } from '../../../schemas/agentModel.schema'
import { apiDelete, apiPost } from '@agent-center/utils/api/api/api'
import { type FeatureAgentsResponse } from '../agentCenterTypes'
import type { AgentCenterPageProps } from '../AgentCenterPage'
import type { useFeatureAgentSession } from '../useFeatureAgentSession/useFeatureAgentSession'

export function useFeatureAgentActions({
  page: props,
  featureAgentSession,
}: {
  page: AgentCenterPageProps
  featureAgentSession: ReturnType<typeof useFeatureAgentSession>
}) {
  const {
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
  } = featureAgentSession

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
  return {
    activeModel,
    activeRuntime,
    send,
    selectedAgent,
    updateMessage,
    runComposerCommand,
    addMentionedFile,
    removeMentionedFile,
    changeModel,
    changeEffort,
    generatePushCommit,
    updateQueuedMessage,
    removeQueuedMessage,
    sendQueuedNow,
    steerQueuedMessages,
    stopAgent,
    answerQuestion,
    respondToApproval,
    handleMessagesScroll,
    enabledModels,
    initialMessageSent,
    scrollToLatest,
    removeAgent,
  }
}
