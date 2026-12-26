import { useEffect } from 'react'
import { featureChatAttachmentUrl } from '../../../../modules/conversations/lib/featureChatAttachments/featureChatAttachments'
import { type OptimisticChatMessage } from '../../../../modules/conversations/lib/useOptimisticMessages/useOptimisticMessages'
import { writeAgentDraft } from '../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import {
  attachmentLimitError,
  attachmentsFit,
} from '../../../../modules/conversations/core/chatAttachments/chatAttachments'
import { AgentQuestionCard } from '../../../../modules/conversations/ui/AgentQuestionCard/AgentQuestionCard'
import { FeaturePlanNotice } from '../../../../components/plan/FeaturePlanNotice/FeaturePlanNotice'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import type { useFeatureAgentSession } from '../../useFeatureAgentSession/useFeatureAgentSession'
import type { useFeatureAgentActions } from '../../useFeatureAgentActions/useFeatureAgentActions'

type Session = ReturnType<typeof useFeatureAgentSession>
type Actions = ReturnType<typeof useFeatureAgentActions>
type Conversation = Session['conversation']

/** Every item of the conversation, each with the time of its turn when it has none. */
function historyItems(conversation: Conversation) {
  return (conversation?.history?.turns ?? []).flatMap((turn) =>
    turn.items.map((item) => ({
      ...item,
      createdAt:
        item.createdAt ??
        (turn as { createdAt?: string }).createdAt ??
        (turn as { startedAt?: string }).startedAt,
    })),
  )
}

function itemText(item: ReturnType<typeof historyItems>[number]): string {
  return (
    item.text ??
    item.content
      ?.filter((part) => part.type === 'text')
      .map((part) => part.text ?? '')
      .join('\n') ??
    ''
  )
}

/** The message's attachments as files; strict fails on the first missing one, otherwise it is skipped. */
async function loadChatAttachments(props: {
  featureId: string
  names: string[]
  strict: boolean
}): Promise<File[]> {
  return (
    await Promise.all(
      props.names.slice(0, 5).map(async (name) => {
        const attachment = featureChatAttachmentUrl({
          featureId: props.featureId,
          token: name,
        })
        const response = await fetch(attachment.url)
        if (!response.ok) {
          if (props.strict) throw new Error(`Could not load ${attachment.name}.`)
          return null
        }
        const blob = await response.blob()
        return new File([blob], attachment.name, {
          type: blob.type || 'application/octet-stream',
        })
      }),
    )
  ).filter((file): file is File => Boolean(file))
}

/** Edit, retry, regenerate, delete and copy actions on the conversation's messages. */
export function useThreadMessageActions({
  featureAgentSession,
  featureAgentActions,
}: {
  featureAgentSession: Session
  featureAgentActions: Actions
}) {
  const {
    selected,
    conversation,
    attachments,
    setDelivery,
    setAttachments,
    setMessage,
    draftAgentId,
    composerRef,
    setHiddenMessageIds,
    optimistic,
    hiddenMessageIds,
  } = featureAgentSession
  const { send } = featureAgentActions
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
      const files = await loadChatAttachments({
        featureId: selected.featureId,
        names: attachmentNames,
        strict: false,
      })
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
        files = await loadChatAttachments({
          featureId: selected.featureId,
          names: attachmentNames,
          strict: true,
        })
      } catch (error) {
        setDelivery(error instanceof Error ? error.message : String(error))
        return
      }
    }
    await send({ text, files, force: true })
  }

  const regenerate = (): void => {
    const last = historyItems(conversation)
      .filter((item) => item.type === 'userMessage')
      .at(-1)
    const text = last ? itemText(last) : ''
    if (text) void send({ text, force: true })
  }

  const deleteMessage = (id: string): void =>
    setHiddenMessageIds((current) => [...new Set([...current, id])])

  const deleteOptimistic = (id: string): void => optimistic.remove(id)
  const sendReply = (text: string): void => {
    void send({ text })
  }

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
    const lines = historyItems(conversation)
      .map((item) => {
        if (!['userMessage', 'agentMessage', 'errorMessage'].includes(item.type))
          return ''
        const text = itemText(item)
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
  return {
    addAttachments,
    editMessage,
    retryMessage,
    regenerate,
    deleteMessage,
    deleteOptimistic,
    retryOptimistic,
    sendReply,
    copyTranscript,
  }
}

/** Whether a message can be sent now; per-turn runtimes start a session on the first message. */
export function canComposeIn(props: {
  changingModel: boolean
  conversation: Conversation
  isFeatureConversation: boolean
  selectedAgentId: string | null
  hasModel: boolean
  activeRuntime: string | undefined
}): boolean {
  const { conversation, activeRuntime } = props
  return (
    !props.changingModel &&
    conversation !== undefined &&
    (props.isFeatureConversation
      ? Boolean(props.selectedAgentId) &&
        props.hasModel &&
        // Per-turn runtimes start a session on the first message.
        (activeRuntime === 'dsh' ||
          activeRuntime === 'claude' ||
          Boolean(conversation.run.threadId))
      : Boolean(conversation.run.threadId))
  )
}

export function ThreadQuestionCard(props: {
  featureAgentSession: Session
  featureAgentActions: Actions
}) {
  const { conversation, questionBusy, questionError, typedAnswerRef } =
    props.featureAgentSession
  if (!conversation?.question) return null
  return (
    <div className='-m-[3px] max-h-[45vh] min-h-0 shrink-0 overflow-y-auto p-[3px]'>
      <AgentQuestionCard
        key={conversation.question.id}
        question={conversation.question}
        busy={questionBusy}
        error={questionError}
        onAnswer={(answer) => void props.featureAgentActions.answerQuestion(answer)}
        typedAnswerRef={typedAnswerRef}
        autoFocus
      />
    </div>
  )
}

export function ThreadBanners(props: { conversation: Conversation; featureId?: string }) {
  const { conversation } = props
  return (
    <>
      {conversation?.run.error ? <ErrorMessage message={conversation.run.error} /> : null}
      {conversation?.historyError ? (
        <ErrorMessage message={`History unavailable: ${conversation.historyError}`} />
      ) : null}
      {conversation?.runtimeError ? (
        <ErrorMessage message={conversation.runtimeError} />
      ) : null}
      {props.featureId ? <FeaturePlanNotice featureId={props.featureId} /> : null}
    </>
  )
}

/** The props of the agent composer: message, attachments, model, source control and queue. */
export function useComposerProps(props: {
  featureAgentSession: Session
  featureAgentActions: Actions
  canCompose: boolean
  addAttachments: (files: File[]) => void
}) {
  const { featureAgentSession, featureAgentActions, canCompose, addAttachments } = props
  const {
    selected,
    changingModel,
    conversation,
    attachments,
    setDelivery,
    setAttachments,
    composerRef,
    message,
    mentionedFiles,
    agentModelSettings,
    sending,
    canManageAgents,
    modelTriggerRef,
    sourceControl,
    sourceControlBusy,
    sourceControlStatus,
    sourceControlPanel,
    mutateSourceControlStatus,
    queuedMessages,
    queueOpen,
    setQueueOpen,
    typedAnswerRef,
    queueReady,
    attachmentsReady,
    stopping,
    fileInput,
  } = featureAgentSession
  const {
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
  } = featureAgentActions
  const isFeatureConversation = selected?.id === 'feature'
  return {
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
            disabled: sending || changingModel || !canManageAgents,
            triggerRef: modelTriggerRef,
            onChange: (modelId: string) => void changeModel(modelId),
            onEffortChange: (effort: string) => void changeEffort(effort),
          }
        : null,
    sourceControl: isFeatureConversation
      ? {
          visible: sourceControl,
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
}
