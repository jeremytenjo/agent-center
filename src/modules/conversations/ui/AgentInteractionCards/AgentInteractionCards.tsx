import {
  CheckIcon,
  ChevronRightIcon,
  CornerDownLeftIcon,
  MessageCircleQuestionIcon,
  SquareTerminalIcon,
  XIcon,
} from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import type {
  ConversationApproval,
  ConversationQuestion,
} from '../../lib/useConversation/useConversation'
import type { QuestionAnswerRecord } from '../../../../schemas/agentType.schema'

/** A pending question's number in the thread and on its card: Q1, Q2, … in the order asked. */
export const questionLabel = (index: number): string => `Q${index + 1}`

/**
 * A pending question in the thread, one line each ("Q1 · Which plan?"), so the
 * human can refer to it while the card above the composer shows it in full.
 */
export function AskedQuestionLines(props: { question: ConversationQuestion }) {
  return (
    <ul aria-label='Questions from the agent' className='flex flex-col gap-1 px-1'>
      {props.question.questions.map((item, index) => (
        <li
          key={item.id}
          data-question-number={index + 1}
          className='flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground'
        >
          <MessageCircleQuestionIcon aria-hidden='true' className='size-3.5 shrink-0' />
          <span className='min-w-0 truncate' title={item.question}>
            {questionLabel(index)} · {item.question.replace(/\s+/g, ' ')}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Questions once answered, one line each in the thread: "Answered · Q1 · Which
 * plan?" with the answer, or "No answer" when it was skipped.
 */
export function AnsweredQuestionLines(props: { answers: QuestionAnswerRecord[] }) {
  return (
    <ul aria-label='Answered questions' className='flex flex-col gap-1 px-1'>
      {props.answers.map((entry, index) => (
        <li
          key={index}
          data-question-number={index + 1}
          className='flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground'
        >
          {entry.answer ? (
            <CheckIcon aria-hidden='true' className='size-3.5 shrink-0' />
          ) : (
            <XIcon aria-hidden='true' className='size-3.5 shrink-0' />
          )}
          <span className='min-w-0 truncate' title={entry.question}>
            {entry.answer ? 'Answered' : 'No answer'} · {questionLabel(index)} ·{' '}
            {entry.question}
          </span>
          {entry.answer ? (
            <span
              className='min-w-0 shrink truncate text-foreground'
              title={entry.answer}
            >
              {entry.answer}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * The agent's pending questions, shown above the composer. Options are radios or
 * checkboxes with a number key each; arrows move between them and Enter sends.
 * A pick is only a pick until Send. Several questions go one at a time. There is
 * no free-text field: the composer below is that, and a message typed there while
 * the card is open answers the current question through `typedAnswerRef`.
 */
export function AgentApprovalCard(props: {
  approval: ConversationApproval
  busy: 'accept' | 'acceptForSession' | 'decline' | null
  error: string | null
  onRespond: (decision: 'accept' | 'acceptForSession' | 'decline') => void
}) {
  const { approval, busy } = props
  return (
    <div className='flex flex-col gap-2'>
      <div className='flex items-center gap-1.5 px-1 text-xs text-muted-foreground'>
        <SquareTerminalIcon aria-hidden='true' className='size-3.5 shrink-0' />
        <span className='min-w-0 truncate'>{approval.title}</span>
        <ChevronRightIcon aria-hidden='true' className='size-3 shrink-0' />
      </div>
      <div className='flex flex-col gap-3 rounded-xl border border-border border-l-2 border-l-primary bg-card p-3 shadow-sm'>
        <p className='text-sm font-medium'>
          {approval.kind === 'command'
            ? 'Run this command?'
            : approval.kind === 'file'
              ? 'Approve these changes?'
              : 'Approve this request?'}
        </p>
        {approval.command ? (
          <pre className='max-h-48 overflow-auto rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words'>
            {approval.command}
          </pre>
        ) : null}
        {approval.cwd ? (
          <p className='text-[11px] text-muted-foreground'>
            In <span className='font-mono break-all'>{approval.cwd}</span>
          </p>
        ) : null}
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            type='button'
            size='sm'
            disabled={Boolean(busy)}
            onClick={() => props.onRespond('accept')}
          >
            {busy === 'accept' ? 'Allowing…' : 'Allow'}
            <CornerDownLeftIcon data-icon='inline-end' />
          </Button>
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={Boolean(busy)}
            onClick={() => props.onRespond('acceptForSession')}
          >
            {busy === 'acceptForSession' ? 'Allowing…' : 'Always allow'}
          </Button>
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={Boolean(busy)}
            onClick={() => props.onRespond('decline')}
          >
            {busy === 'decline' ? 'Denying…' : 'Deny'}
          </Button>
        </div>
        {props.error ? (
          <p role='alert' className='text-xs text-destructive'>
            {props.error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
