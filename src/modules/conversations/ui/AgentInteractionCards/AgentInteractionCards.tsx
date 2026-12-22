import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
} from 'react'
import {
  CheckIcon,
  ChevronRightIcon,
  CornerDownLeftIcon,
  MessageCircleQuestionIcon,
  SquareTerminalIcon,
  XIcon,
} from 'lucide-react'
import { Button } from '@agent-center/components/ui/button'
import { Checkbox } from '@agent-center/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@agent-center/components/ui/radio-group'
import { cn } from 'cn'
import type {
  ConversationApproval,
  ConversationQuestion,
} from '../../lib/useConversation/useConversation'
import type { QuestionAnswerRecord } from '@agent-center/schemas/agentType.schema'

type QuestionItem = ConversationQuestion['questions'][number]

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
export function AgentQuestionCard(props: {
  question: ConversationQuestion
  busy: boolean
  error: string | null
  onAnswer: (answer: unknown) => void
  /** Set while the card is shown: answers the current question with typed text. */
  /** Returns true: while the card is open, everything typed answers it. */
  typedAnswerRef?: MutableRefObject<((text: string) => boolean) | null>
  autoFocus?: boolean
}) {
  const questions = props.question.questions
  const [current, setCurrent] = useState(0)
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const optionsRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const index = Math.min(current, questions.length - 1)
  const item = questions[index]
  const last = index === questions.length - 1
  const chosen = item ? (selected[item.id] ?? []) : []
  const typed = item ? custom[item.id] : undefined
  const answered = chosen.length > 0 || Boolean(typed)

  const submit = (values: {
    selected: Record<string, string[]>
    custom: Record<string, string>
  }): void => {
    props.onAnswer({
      answers: questions.map((entry) => {
        const text = values.custom[entry.id]?.trim()
        const picks = values.selected[entry.id] ?? []
        return {
          id: entry.id,
          selected: text && !entry.multiSelect ? [] : picks,
          ...(text ? { custom: text } : {}),
        }
      }),
    })
  }
  const advance = (values: {
    selected: Record<string, string[]>
    custom: Record<string, string>
  }): void => {
    if (last) submit(values)
    else setCurrent(index + 1)
  }
  const pick = (entry: QuestionItem, label: string): void => {
    setSelected((state) => {
      const picks = state[entry.id] ?? []
      if (!entry.multiSelect) return { ...state, [entry.id]: [label] }
      return {
        ...state,
        [entry.id]: picks.includes(label)
          ? picks.filter((value) => value !== label)
          : [...picks, label],
      }
    })
    // A pick replaces a typed answer to a single-answer question.
    if (!entry.multiSelect && custom[entry.id])
      setCustom((state) => {
        const { [entry.id]: _dropped, ...rest } = state
        return rest
      })
  }
  const skip = (): void => {
    if (!item) return
    const { [item.id]: _picks, ...restSelected } = selected
    const { [item.id]: _text, ...restCustom } = custom
    setSelected(restSelected)
    setCustom(restCustom)
    advance({ selected: restSelected, custom: restCustom })
  }

  useEffect(() => {
    if (!props.typedAnswerRef) return
    const ref = props.typedAnswerRef
    ref.current = (text: string) => {
      if (!item || props.busy) return true
      const next = { selected, custom: { ...custom, [item.id]: text } }
      setCustom(next.custom)
      advance(next)
      return true
    }
    return () => {
      ref.current = null
    }
  })
  useEffect(() => {
    if (!props.autoFocus) return
    optionsRef.current
      ?.querySelector<HTMLElement>('[data-question-option]')
      ?.focus({ preventScroll: true })
  }, [props.autoFocus, props.question.id, index])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!item || props.busy) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const target = event.target as HTMLElement
    if (target.closest('textarea, input, [contenteditable="true"]')) return
    const options = item.options ?? []
    const digit = Number(event.key)
    if (Number.isInteger(digit) && digit >= 1 && digit <= options.length) {
      event.preventDefault()
      pick(item, options[digit - 1].label)
      optionsRef.current
        ?.querySelectorAll<HTMLElement>('[data-question-option]')
        [digit - 1]?.focus({ preventScroll: true })
      return
    }
    const role = target.getAttribute('role')
    if (event.key === 'Enter' && (role === 'checkbox' || role === 'radio')) {
      event.preventDefault()
      if (answered) advance({ selected, custom })
      return
    }
    // Radix moves between radios itself; checkboxes get the same arrows here.
    if (role === 'checkbox' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const controls = [
        ...(optionsRef.current?.querySelectorAll<HTMLElement>('[data-question-option]') ??
          []),
      ]
      const at = controls.indexOf(target)
      const next = controls[at + (event.key === 'ArrowDown' ? 1 : -1)]
      if (next) {
        event.preventDefault()
        next.focus()
      }
    }
  }

  if (!item) return null
  const options = item.options ?? []
  const about = [item.header, 'Agent asks'].filter(Boolean).join(' · ')
  const row = (option: { label: string; description?: string }, position: number) => (
    <label
      key={option.label}
      className={cn(
        'flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background px-3 py-2.5 text-sm transition-colors hover:bg-muted/60',
        'has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/10',
        props.busy && 'cursor-not-allowed opacity-50',
      )}
    >
      {item.multiSelect ? (
        <Checkbox
          data-question-option=''
          checked={chosen.includes(option.label)}
          onCheckedChange={() => pick(item, option.label)}
          disabled={props.busy}
          aria-keyshortcuts={String(position + 1)}
          className='mt-0.5'
        />
      ) : (
        <RadioGroupItem
          data-question-option=''
          value={option.label}
          disabled={props.busy}
          aria-keyshortcuts={String(position + 1)}
          className='mt-0.5'
        />
      )}
      <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <span className='font-medium text-pretty'>{option.label}</span>
        {option.description ? (
          <span className='text-xs text-pretty text-muted-foreground'>
            {option.description}
          </span>
        ) : null}
      </span>
      <kbd
        aria-hidden='true'
        className='flex size-5 shrink-0 items-center justify-center rounded-md border border-border font-mono text-[11px] text-muted-foreground'
      >
        {position + 1}
      </kbd>
    </label>
  )

  return (
    <div
      role='group'
      aria-labelledby={titleId}
      data-question={props.question.id}
      onKeyDown={onKeyDown}
      className='flex flex-col gap-3 px-1'
    >
      <div className='flex items-start gap-3'>
        <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <p id={titleId} className='text-sm font-medium text-pretty whitespace-pre-wrap'>
            {questions.length > 1 ? `${questionLabel(index)} · ` : ''}
            {item.question}
          </p>
          <p className='text-xs text-muted-foreground'>{about}</p>
        </div>
        {questions.length > 1 ? (
          <span
            aria-label={`Question ${index + 1} of ${questions.length}`}
            className='shrink-0 text-xs text-muted-foreground tabular-nums'
          >
            {index + 1} / {questions.length}
          </span>
        ) : null}
      </div>
      {item.detail ? (
        <pre className='max-h-48 overflow-auto rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-words'>
          {item.detail}
        </pre>
      ) : null}
      {options.length ? (
        item.multiSelect ? (
          <div ref={optionsRef} className='flex flex-col gap-1.5'>
            {options.map(row)}
          </div>
        ) : (
          <RadioGroup
            ref={optionsRef}
            aria-labelledby={titleId}
            value={chosen[0] ?? ''}
            onValueChange={(value) => pick(item, value)}
            disabled={props.busy}
            className='flex flex-col gap-1.5'
          >
            {options.map(row)}
          </RadioGroup>
        )
      ) : null}
      {typed ? (
        <div className='flex items-start gap-2 rounded-lg border border-primary bg-primary/10 px-3 py-2 text-sm'>
          <span className='min-w-0 flex-1 whitespace-pre-wrap'>
            <span className='text-muted-foreground'>Your answer: </span>
            {typed}
          </span>
          <Button
            type='button'
            size='icon-xs'
            variant='ghost'
            aria-label='Clear your answer'
            disabled={props.busy}
            onClick={() =>
              setCustom((state) => {
                const { [item.id]: _dropped, ...rest } = state
                return rest
              })
            }
          >
            <XIcon />
          </Button>
        </div>
      ) : (
        <p className='text-xs text-muted-foreground'>
          {options.length
            ? 'Or type your own answer in the message box below.'
            : 'Answer it by typing in the message box below.'}
        </p>
      )}
      <div className='flex flex-wrap items-center justify-end gap-2'>
        {index > 0 ? (
          <Button
            type='button'
            size='sm'
            variant='ghost'
            className='me-auto'
            disabled={props.busy}
            onClick={() => setCurrent(index - 1)}
          >
            Previous
          </Button>
        ) : null}
        <Button
          type='button'
          size='sm'
          variant='outline'
          disabled={props.busy}
          onClick={skip}
        >
          Skip
        </Button>
        <Button
          type='button'
          size='sm'
          disabled={props.busy || !answered}
          onClick={() => advance({ selected, custom })}
        >
          {last ? (props.busy ? 'Sending…' : 'Send') : 'Next'}
        </Button>
      </div>
      {props.error ? (
        <p role='alert' className='text-xs text-destructive'>
          {props.error}
        </p>
      ) : null}
    </div>
  )
}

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
