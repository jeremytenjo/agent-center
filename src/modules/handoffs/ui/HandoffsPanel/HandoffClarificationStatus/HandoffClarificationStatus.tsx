import { MessageCircleQuestionIcon } from 'lucide-react'

import { openHandoffsPanel } from '../../../lib/handoffsPanel/handoffsPanel'
import { openClarificationStatuses } from '../../../../../schemas/handoffClarification.schema'
import type { HandoffView } from '../../../../../schemas/handoffView.schema'
import { Button } from '../../../../../components/ui/button'
import { ConversationLink } from '../ConversationLink/ConversationLink'

/**
 * What the selected attempt waits on while a question is with its Manager,
 * derived from the clarification record: the Manager evaluating it, the
 * person's decision, or delivery of the recorded answer. Nothing here is a
 * separate runtime state.
 */
export function HandoffClarificationStatus(props: { view: HandoffView; runId: string }) {
  const open = props.view.clarifications.find(
    (item) =>
      item.runId === props.runId &&
      (openClarificationStatuses as readonly string[]).includes(item.status),
  )
  if (!open) return null
  const label =
    open.status === 'awaiting_user'
      ? 'Waiting for your decision in the Manager conversation.'
      : open.status === 'answered'
        ? 'The Manager answered. Agent Center delivers it when the implementation runtime and its workspace are free.'
        : open.decision
          ? 'The Manager is preparing an answer from your decision.'
          : 'Waiting for the Manager to answer the implementation agent’s question.'
  return (
    <div
      role='status'
      data-testid='handoff-clarification-status'
      className='flex min-w-0 flex-col gap-1 rounded-md bg-info/10 p-2 text-[11px]'
    >
      <span className='flex items-start gap-1.5'>
        <MessageCircleQuestionIcon
          aria-hidden
          className='mt-px size-3.5 shrink-0 text-info'
        />
        <span className='text-pretty'>{label}</span>
      </span>
      <span className='line-clamp-2 pl-5 text-pretty text-muted-foreground'>
        {open.question}
      </span>
      {open.source === 'runtime_question' && open.status !== 'answered' ? (
        <span className='pl-5 text-pretty text-muted-foreground'>
          You can still answer below; the first answer is the one the agent receives.
        </span>
      ) : null}
      <span className='flex flex-wrap items-center gap-2 pl-5'>
        <ConversationLink
          label='Manager'
          conversation={props.view.conversations[open.managerConversationId]}
        />
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='h-5 px-1.5 text-[10px]'
          onClick={() =>
            openHandoffsPanel({
              handoffId: props.view.handoff.id,
              runId: props.runId,
              tab: 'exchange',
            })
          }
        >
          View question
        </Button>
      </span>
    </div>
  )
}
