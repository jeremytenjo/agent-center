import {
  type ConversationApproval,
  type ConversationQuestion,
  type ConversationItem,
} from '../../../lib/useConversation/useConversation'
import { ConversationThread } from '../../ConversationThread/ConversationThread'
import type { MessageQueueView } from '../../../lib/useServerMessageQueue/useServerMessageQueue'
import { ScrollToBottomButton } from '../../../../../components/ui/ScrollToBottomButton/ScrollToBottomButton'
import { useStickToBottom } from '../../../../../utils/lib/useStickToBottom/useStickToBottom'
import {
  type AgentConversation,
  type AgentConversationCta,
} from '../../../../../schemas/agentType.schema'
import { useAgentRequestAnswers } from '../utils/useAgentRequestAnswers/useAgentRequestAnswers'
import type { useConversationThreadItems } from '../utils/useConversationThreadItems/useConversationThreadItems'
import type { useConversationSending } from '../utils/useConversationSending/useConversationSending'

export type ConversationInspection = {
  conversation: AgentConversation
  busy: boolean
  progress: string
  activities?: ConversationItem[]
  runtimeError: string | null
  ownershipUncertain?: boolean
  /** Why the server is holding this conversation's sent messages, if it is. */
  waitingReason?: string | null
  /** The conversation currently holding the shared checkout. */
  waitingOnConversationId?: string | null
  queuedCount?: number
  /** Messages the server sends when the agent is idle. */
  messageQueue?: MessageQueueView
  question?: ConversationQuestion | null
  approval?: ConversationApproval | null
  model: string
  runtime: string | null
}

/** The conversation thread with its message actions, working state and scroll button. */
export function PaneThread(props: {
  thread: ReturnType<typeof useConversationThreadItems>
  sendState: ReturnType<typeof useConversationSending>
  data?: ConversationInspection
  busy: boolean
  pendingSince: string | null
  workingSince?: string | null
  requests: ReturnType<typeof useAgentRequestAnswers>
  scroll: ReturnType<typeof useStickToBottom>
  onOpenChanges: (path?: string) => void
  onDeleteMessage: (id: string) => void
  onCta: (cta: AgentConversationCta) => void
}) {
  const { groups, attachmentsFor, optimistic, inFlight, plan } = props.thread
  const { editMessage, retryMessage, regenerate, retryOptimistic, sending } =
    props.sendState
  const { busy, pendingSince, workingSince, requests, scroll } = props
  const data = props.data
  const progress = data?.progress ?? ''
  return (
    <>
      <ConversationThread
        compact
        className='min-h-0 flex-1 gap-4 overflow-y-auto px-1 pb-2'
        groups={groups}
        actions={{
          onOpenChanges: props.onOpenChanges,
          attachments: attachmentsFor,
          onEditMessage: (text, ids) => void editMessage(text, ids),
          onRetryMessage: (text, ids) => void retryMessage(text, ids),
          onRegenerate: regenerate,
          onDeleteMessage: props.onDeleteMessage,
          onCta: props.onCta,
          onSendReply:
            !data?.waitingReason && !busy && !sending
              ? (text) => void props.sendState.send({ text, files: [] })
              : undefined,
        }}
        optimisticMessages={optimistic.messages}
        optimisticActions={{
          onRetry: retryOptimistic,
          onDelete: (id) => optimistic.remove(id),
          // Resending now would drop the message (busy) or run it twice (the
          // server already holds it for the shared checkout).
          resendBlockedReason: data?.waitingReason
            ? 'Already waiting to send'
            : busy || sending
              ? 'Wait for the current reply to finish'
              : null,
        }}
        working={{
          // A message the server is holding for the shared checkout shows the
          // waiting notice instead of a working state.
          active:
            busy ||
            (!data?.waitingReason && (pendingSince !== null || Boolean(inFlight))),
          startedAt: workingSince ?? pendingSince ?? inFlight?.createdAt ?? null,
          progress,
        }}
        plan={plan}
        question={data?.question ?? null}
        approval={
          data?.approval
            ? {
                value: data.approval,
                busy: requests.approval.busy,
                error: requests.approval.error,
                onRespond: requests.approval.respond,
              }
            : null
        }
        scrollRef={scroll.ref}
        onScroll={scroll.onScroll}
      />

      <ScrollToBottomButton
        visible={!scroll.atBottom}
        progress={scroll.progress}
        onClick={scroll.scrollToLatest}
      />
    </>
  )
}
