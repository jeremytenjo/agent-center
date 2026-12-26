import {
  ConversationThread,
  groupConversationItems,
  type ConversationGroup,
} from '../../../modules/conversations/ui/ConversationThread/ConversationThread'
import { useMemo, type ReactNode } from 'react'
import { requestWorkspaceDiff } from '../../../modules/sourceControl/lib/workspaceDiffRequest/workspaceDiffRequest'
import type { useFeatureAgentSession } from '../useFeatureAgentSession/useFeatureAgentSession'
import type { useFeatureAgentActions } from '../useFeatureAgentActions/useFeatureAgentActions'
import {
  ThreadBanners,
  ThreadQuestionCard,
  canComposeIn,
  useComposerProps,
  useThreadMessageActions,
} from './useFeatureAgentThreadParts/useFeatureAgentThreadParts'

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
    optimistic,
    conversationItems,
    featureTaskPlan,
    liveStartedAt,
    sourceControlPanel,
    approvalBusy,
    approvalError,
    messagesRef,
  } = featureAgentSession
  const {
    activeModel,
    activeRuntime,
    selectedAgent,
    respondToApproval,
    handleMessagesScroll,
  } = featureAgentActions

  const isFeatureConversation = selected?.id === 'feature'

  const canCompose = canComposeIn({
    changingModel,
    conversation,
    isFeatureConversation,
    selectedAgentId,
    hasModel: Boolean(activeModel),
    activeRuntime,
  })

  const messageActions = useThreadMessageActions({
    featureAgentSession,
    featureAgentActions,
  })
  const { addAttachments, retryMessage, retryOptimistic, deleteOptimistic } =
    messageActions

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

  const composerProps = useComposerProps({
    featureAgentSession,
    featureAgentActions,
    canCompose,
    addAttachments,
  })

  const questionCard = conversation?.question ? (
    <ThreadQuestionCard
      featureAgentSession={featureAgentSession}
      featureAgentActions={featureAgentActions}
    />
  ) : null

  const threadActions = {
    featureId: selected?.featureId ?? '',
    agentId: isFeatureConversation
      ? selectedAgentId
      : (selected?.agentId ?? conversation?.agent?.id ?? null),
    onEditMessage: messageActions.editMessage,
    onRetryMessage: (text: string, attachmentNames: string[]) =>
      void retryMessage(text, attachmentNames),
    onRegenerate: messageActions.regenerate,
    onDeleteMessage: messageActions.deleteMessage,
    onSendReply: canCompose ? messageActions.sendReply : undefined,
    onOpenChanges: (path?: string) => {
      // A feature agent's changes live in its own worktree, which the project's
      // Source Code tab does not show.
      if (path && !isFeatureConversation && requestWorkspaceDiff(path)) return
      sourceControlPanel.open(path)
    },
  }

  const threadBanners = (
    <ThreadBanners conversation={conversation} featureId={selected?.featureId} />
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
  return {
    conversationThread,
    questionCard,
    composerProps,
    copyTranscript: messageActions.copyTranscript,
  }
}
