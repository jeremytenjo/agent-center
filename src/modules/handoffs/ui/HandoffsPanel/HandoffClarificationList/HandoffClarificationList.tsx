import type { HandoffClarification } from '../../../../../schemas/handoffClarification.schema'
import type { HandoffConversationRef } from '../../../../../schemas/handoffView.schema'
import { ConversationLink } from '../ConversationLink/ConversationLink'
import { StatusText } from '../StatusText/StatusText'
import {
  clarificationStatusLabels,
  formatTime,
} from '../utils/handoffLabels/handoffLabels'

/**
 * The questions one execution attempt asked its Manager, in order: the
 * original question and options, an escalation to the person and their
 * decision, the Manager's answer, and how it ended. Manager answers and the
 * person's decisions are labelled apart; neither is a provider permission,
 * which stays in the implementation conversation.
 */
export function HandoffClarificationList(props: {
  clarifications: HandoffClarification[]
  conversations: Record<string, HandoffConversationRef>
}) {
  if (!props.clarifications.length) return null
  return (
    <div className='flex flex-col gap-1.5' data-testid='handoff-clarifications'>
      {props.clarifications.map((clarification) => {
        const status = clarificationStatusLabels[clarification.status]
        return (
          <div
            key={clarification.id}
            data-testid='handoff-clarification'
            className='flex min-w-0 flex-col gap-1 rounded-md bg-muted/30 p-2 text-[11px]'
          >
            <div className='flex flex-wrap items-center gap-x-2 gap-y-0.5'>
              <span className='font-medium'>Question to the Manager</span>
              <StatusText label={status.label} tone={status.tone} />
              <span className='text-muted-foreground'>
                {formatTime({ value: clarification.createdAt }).text} ·{' '}
                {clarification.source === 'agent_tool'
                  ? 'asked through its handoff tool'
                  : 'asked through its question tool'}
              </span>
            </div>
            <p className='text-pretty whitespace-pre-wrap [overflow-wrap:anywhere]'>
              {clarification.question}
            </p>
            {clarification.options.length ? (
              <ul className='flex list-disc flex-col gap-0.5 pl-4 text-muted-foreground'>
                {clarification.options.map((option) => (
                  <li key={option.label} className='text-pretty'>
                    {option.label}
                    {option.description ? ` — ${option.description}` : ''}
                  </li>
                ))}
              </ul>
            ) : null}
            {clarification.escalation ? (
              <div className='flex flex-col gap-0.5 border-l-2 border-warning/50 pl-2'>
                <span>
                  <span className='font-medium'>Escalated to you</span>
                  <span className='text-muted-foreground'>
                    {' '}
                    · {formatTime({ value: clarification.escalation.escalatedAt }).text}
                  </span>
                </span>
                <span className='text-pretty text-muted-foreground'>
                  {clarification.escalation.reason}
                </span>
                {clarification.escalation.recommendation ? (
                  <span className='text-pretty text-muted-foreground'>
                    Manager recommended: {clarification.escalation.recommendation}
                  </span>
                ) : null}
                {clarification.escalation.scopeExpansion ? (
                  <span className='text-muted-foreground'>
                    Some choices would expand the authorized scope.
                  </span>
                ) : null}
              </div>
            ) : null}
            {clarification.decision ? (
              <div className='flex flex-col gap-0.5 border-l-2 border-info/50 pl-2'>
                <span>
                  <span className='font-medium'>
                    Decision by {clarification.decision.decidedBy.name}
                  </span>
                  <span className='text-muted-foreground'>
                    {' '}
                    · {formatTime({ value: clarification.decision.decidedAt }).text}
                  </span>
                </span>
                {clarification.decision.choice ? (
                  <span className='text-pretty'>{clarification.decision.choice}</span>
                ) : null}
                {clarification.decision.note ? (
                  <span className='text-pretty text-muted-foreground'>
                    {clarification.decision.note}
                  </span>
                ) : null}
              </div>
            ) : null}
            {clarification.response ? (
              <div className='flex flex-col gap-0.5 border-l-2 border-success/50 pl-2'>
                <span className='flex flex-wrap items-center gap-x-1'>
                  <span className='font-medium'>Manager answered</span>
                  <span className='text-muted-foreground'>
                    · {formatTime({ value: clarification.response.respondedAt }).text} ·
                  </span>
                  <ConversationLink
                    conversation={
                      props.conversations[clarification.managerConversationId]
                    }
                  />
                </span>
                {clarification.response.choice ? (
                  <span className='text-pretty'>{clarification.response.choice}</span>
                ) : null}
                <span className='text-pretty whitespace-pre-wrap [overflow-wrap:anywhere]'>
                  {clarification.response.answer}
                </span>
              </div>
            ) : null}
            {clarification.status === 'resolved' ? (
              <span className='text-muted-foreground'>
                {formatTime({ value: clarification.resolvedAt }).text} · The answer
                reached the implementation agent; the same attempt continued.
              </span>
            ) : clarification.outcomeNote ? (
              <span className='text-pretty text-muted-foreground'>
                {formatTime({ value: clarification.resolvedAt }).text} ·{' '}
                {clarification.outcomeNote}
              </span>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
