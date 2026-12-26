import type { ComponentProps, MutableRefObject } from 'react'
import { type ConversationQuestion } from '../../../lib/useConversation/useConversation'
import { AgentQuestionCard } from '../../AgentQuestionCard/AgentQuestionCard'
import { ConversationWaitingNotice } from '../ConversationWaitingNotice/ConversationWaitingNotice'
import {
  type AgentConversation,
  MANAGER_AGENT_TYPE_ID,
} from '../../../../../schemas/agentType.schema'
import { useAgentRequestAnswers } from '../utils/useAgentRequestAnswers/useAgentRequestAnswers'
import { SetupConversationProgress } from '../../../../projectSetup/ui/ProjectSetup/SetupConversationProgress/SetupConversationProgress'
import { InitiativeAuthorizationCard } from '../../../../handoffs/ui/InitiativeAuthorizationCard/InitiativeAuthorizationCard'

/** Setup progress, an open question, initiative authorization and the waiting notice. */
export function PaneBottomCards(props: {
  conversation: AgentConversation
  isProjectSetup: boolean
  canSend: boolean
  busy: boolean
  question?: ConversationQuestion | null
  waitingReason?: string | null
  waitingOnConversationId?: string | null
  queuedCount?: number
  continuingQueued?: boolean
  onContinueQueued?: () => void
  requests: ReturnType<typeof useAgentRequestAnswers>
  typedAnswerRef: MutableRefObject<((text: string) => boolean) | null>
  onStart: (message: string) => void
  onProviderConnected: ComponentProps<
    typeof SetupConversationProgress
  >['onProviderConnected']
}) {
  const { conversation, isProjectSetup, canSend, busy, requests, typedAnswerRef } = props
  return (
    <>
      {isProjectSetup && !props.question ? (
        <SetupConversationProgress
          conversationId={conversation.id}
          canSend={canSend}
          onStart={props.onStart}
          onProviderConnected={props.onProviderConnected}
          typedAnswerRef={typedAnswerRef}
        />
      ) : null}
      {props.question ? (
        <div className='-m-[3px] max-h-[45%] min-h-0 shrink-0 overflow-y-auto p-[3px]'>
          <AgentQuestionCard
            key={props.question.id}
            question={props.question}
            busy={requests.question.busy}
            error={requests.question.error}
            onAnswer={requests.question.answer}
            typedAnswerRef={typedAnswerRef}
            autoFocus
          />
        </div>
      ) : null}
      {conversation?.typeId === MANAGER_AGENT_TYPE_ID && conversation.typeBuiltIn ? (
        <InitiativeAuthorizationCard managerConversationId={conversation.id} />
      ) : null}
      {!busy && props.waitingReason ? (
        <ConversationWaitingNotice
          reason={props.waitingReason}
          waitingOnConversationId={props.waitingOnConversationId}
          count={props.queuedCount ?? 1}
          continuing={props.continuingQueued}
          onContinue={props.onContinueQueued}
        />
      ) : null}
    </>
  )
}
