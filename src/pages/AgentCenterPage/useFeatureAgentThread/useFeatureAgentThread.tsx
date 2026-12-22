import { featureChatAttachmentUrl } from '@agent-center/modules/conversations/lib/featureChatAttachments/featureChatAttachments'
import { type OptimisticChatMessage } from '@agent-center/modules/conversations/lib/useOptimisticMessages/useOptimisticMessages'
import { writeAgentDraft } from '@agent-center/modules/conversations/lib/agentDrafts/agentDrafts'
import {
  ConversationThread,
  groupConversationItems,
  type ConversationGroup,
} from '@agent-center/modules/conversations/ui/ConversationThread/ConversationThread'
import { AgentQuestionCard } from '@agent-center/modules/conversations/ui/AgentInteractionCards/AgentInteractionCards'
import {
  attachmentLimitError,
  attachmentsFit,
} from '@agent-center/modules/conversations/core/chatAttachments/chatAttachments'
import { useEffect, useMemo, type ReactNode } from 'react'
import { FeaturePlanNotice } from '@agent-center/components/plan/FeaturePlanNotice/FeaturePlanNotice'
import { requestWorkspaceDiff } from '@agent-center/modules/sourceControl/lib/workspaceDiffRequest/workspaceDiffRequest'
import type { useFeatureAgentSession } from '../useFeatureAgentSession/useFeatureAgentSession'
import type { useFeatureAgentActions } from '../useFeatureAgentActions/useFeatureAgentActions'

export function useFeatureAgentThread({
  featureAgentSession,
  featureAgentActions,
}: {
  featureAgentSession: ReturnType<typeof useFeatureAgentSession>
  featureAgentActions: ReturnType<typeof useFeatureAgentActions>
}) {
  const {
    selected,
    changingModel,
    conversation,
    selectedAgentId,
    attachments,
    setDelivery,
    setAttachments,
    setMessage,
    draftAgentId,
    composerRef,
    setHiddenMessageIds,
    optimistic,
    hiddenMessageIds,
    conversationItems,
    featureTaskPlan,
    liveStartedAt,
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
    questionBusy,
    questionError,
    approvalBusy,
    approvalError,
    messagesRef,
  } = featureAgentSession
  const {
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
  } = featureAgentActions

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
    onOpenChanges: (path?: string) => {
      // A feature agent's changes live in its own worktree, which the project's
      // Source Code tab does not show.
      if (path && !isFeatureConversation && requestWorkspaceDiff(path)) return
      sourceControlPanel.open(path)
    },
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
  return { conversationThread, questionCard, composerProps, copyTranscript }
}
