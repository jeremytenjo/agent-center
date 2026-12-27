import type { ComposerQueuedMessage } from '../../../../modules/conversations/lib/useConversationQueue/useConversationQueue'
import { uploadChatAttachments } from '../../../../modules/conversations/lib/uploadChatAttachments/uploadChatAttachments'
import { useEffect, useRef } from 'react'
import { clearAgentDraft } from '../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { resolveAgentModel } from '../../../../modules/providers/core/agentModels/agentModels'
import type { AgentModelSummary } from '../../../../schemas/agentModel.schema'
import { apiPost } from '../../../../utils/api/api/api'
import type { AgentCenterPageProps } from '../../AgentCenterPage'
import type { useFeatureAgentSession } from '../../useFeatureAgentSession/useFeatureAgentSession'

type Session = ReturnType<typeof useFeatureAgentSession>
type Send = (override?: {
  text: string
  files?: File[]
  force?: boolean
}) => Promise<void>

/** Answers to the agent's open question and approval request, and stopping its turn. */
export function usePendingRequestActions({ session }: { session: Session }) {
  const {
    selected,
    selectedAgentId,
    conversation,
    setQuestionBusy,
    setQuestionError,
    mutateConversation,
    setApprovalBusy,
    setApprovalError,
    composerRef,
    stopping,
    queuePaused,
    setStopping,
    setDelivery,
  } = session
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
  return { answerQuestion, respondToApproval, stopAgent }
}

/** Sending a message now, or queueing it while the agent works, and draining the queue. */
export function useSendMessage({
  page: props,
  session,
}: {
  page: AgentCenterPageProps
  session: Session
}) {
  const {
    setMessage,
    selected,
    draftAgentId,
    setMentionedFiles,
    selectedAgentId,
    conversation,
    mutateConversation,
    setQueuedMessages,
    setQueueOpen,
    setAttachments,
    composerRef,
    queuedMessages,
    queuePaused,
    setDelivery,
    stickToBottom,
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
  } = session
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
      const { attachments: files } = await uploadChatAttachments({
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

  return { send, initialMessageSent }
}

/** Editing, removing and sending the messages waiting in the queue. */
export function useQueueActions(props: { session: Session; send: Send }) {
  const { setQueuedMessages, queuedMessages } = props.session
  const { send } = props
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
  return { updateQueuedMessage, removeQueuedMessage, sendQueuedNow, steerQueuedMessages }
}

/** Keeps the thread pinned to the newest message while the person is at the bottom. */
export function useThreadScroll({ session }: { session: Session }) {
  const { messagesRef, stickToBottom, setAtBottom, composerRef } = session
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
  return { handleMessagesScroll, scrollToLatest }
}

/** The conversation's model, and handing the conversation off to another one. */
export function useModelChange({ session }: { session: Session }) {
  const {
    selected,
    selectedAgentId,
    conversation,
    mutateConversation,
    setDelivery,
    changingModel,
    mutateFeatureAgents,
    agentModelSettings,
    setChangingModel,
  } = session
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
  return { enabledModels, activeModel, activeRuntime, changeModel }
}
