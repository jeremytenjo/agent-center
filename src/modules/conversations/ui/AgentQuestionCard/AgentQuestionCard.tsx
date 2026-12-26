import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
  type RefObject,
} from 'react'
import { XIcon } from 'lucide-react'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { Card } from '../../../../components/ui/card'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Checkbox } from '../../../../components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '../../../../components/ui/radio-group'
import { cn } from 'cn'
import type { ConversationQuestion } from '../../lib/useConversation/useConversation'
import { parseRecommendedOption } from '../../lib/parseMessageOptions/parseMessageOptions'
import { questionLabel } from '../AgentInteractionCards/AgentInteractionCards'
import { focusIsHeldElsewhere } from '../../../../utils/lib/focusIsHeldElsewhere/focusIsHeldElsewhere'

type QuestionItem = ConversationQuestion['questions'][number]
type AnswerValues = { selected: Record<string, string[]>; custom: Record<string, string> }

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
  const optionsRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const answers = useQuestionAnswers({
    question: props.question,
    onAnswer: props.onAnswer,
  })
  const { questions, index, item, chosen, typed, selected, custom, setCustom, advance } =
    answers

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
    // A card that appears while the person types elsewhere must not take the caret.
    if (focusIsHeldElsewhere({ within: optionsRef.current })) return
    optionsRef.current
      ?.querySelector<HTMLElement>('[data-question-option]')
      ?.focus({ preventScroll: true })
  }, [props.autoFocus, props.question.id, index])

  if (!item) return null
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void =>
    handleQuestionKey({ event, item, busy: props.busy, optionsRef, answers })
  const options = item.options ?? []
  const about = [item.header, 'Agent asks'].filter(Boolean).join(' · ')
  const row = (option: { label: string; description?: string }, position: number) => (
    <QuestionOption
      key={option.label}
      option={option}
      position={position}
      item={item}
      checked={chosen.includes(option.label)}
      busy={props.busy}
      onPick={() => answers.pick(item, option.label)}
    />
  )

  return (
    <Card
      size='sm'
      role='group'
      aria-labelledby={titleId}
      data-question={props.question.id}
      onKeyDown={onKeyDown}
      className='gap-0 overflow-hidden py-0'
    >
      <div className='flex items-start gap-3 border-b border-border/60 px-4 py-3'>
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
        <pre className='max-h-48 overflow-auto border-b border-border/60 bg-muted/40 px-4 py-2 font-mono text-xs whitespace-pre-wrap break-words'>
          {item.detail}
        </pre>
      ) : null}
      {options.length ? (
        item.multiSelect ? (
          <div ref={optionsRef} className='flex flex-col divide-y divide-border/60'>
            {options.map(row)}
          </div>
        ) : (
          <RadioGroup
            ref={optionsRef}
            aria-labelledby={titleId}
            value={chosen[0] ?? ''}
            onValueChange={(value) => answers.pick(item, value)}
            disabled={props.busy}
            className='flex flex-col gap-0 divide-y divide-border/60'
          >
            {options.map(row)}
          </RadioGroup>
        )
      ) : null}
      <div className='border-t border-border/60 px-4 py-2'>
        {typed ? (
          <TypedAnswer typed={typed} busy={props.busy} onClear={answers.clearTyped} />
        ) : (
          <p className='text-xs text-muted-foreground'>
            {options.length
              ? 'Or type your own answer in the message box below.'
              : 'Answer it by typing in the message box below.'}
          </p>
        )}
      </div>
      <QuestionFooter answers={answers} busy={props.busy} />
      {props.error ? (
        <div className='border-t border-border/60 px-4 py-2'>
          <ErrorMessage size='sm' message={props.error} />
        </div>
      ) : null}
    </Card>
  )
}

/** The picks and typed answers for each question, and moving between them. */
function useQuestionAnswers(props: {
  question: ConversationQuestion
  onAnswer: (answer: unknown) => void
}) {
  const questions = props.question.questions
  const [current, setCurrent] = useState(0)
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const index = Math.min(current, questions.length - 1)
  const item = questions[index]
  const last = index === questions.length - 1
  const chosen = item ? (selected[item.id] ?? []) : []
  const typed = item ? custom[item.id] : undefined
  const answered = chosen.length > 0 || Boolean(typed)

  const submit = (values: AnswerValues): void => {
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
  const advance = (values: AnswerValues): void => {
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
  const clearTyped = (): void => {
    if (!item) return
    setCustom((state) => {
      const { [item.id]: _dropped, ...rest } = state
      return rest
    })
  }
  return {
    questions,
    index,
    item,
    last,
    chosen,
    typed,
    answered,
    selected,
    custom,
    setCustom,
    setCurrent,
    advance,
    pick,
    skip,
    clearTyped,
  }
}

type QuestionAnswers = ReturnType<typeof useQuestionAnswers>

/** Number keys pick an option, Enter moves on, and arrows move between checkboxes. */
function handleQuestionKey(props: {
  event: KeyboardEvent<HTMLDivElement>
  item: QuestionItem
  busy: boolean
  optionsRef: RefObject<HTMLDivElement | null>
  answers: QuestionAnswers
}) {
  const { event, item, optionsRef } = props
  const { pick, answered, advance, selected, custom } = props.answers
  if (props.busy) return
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

function QuestionOption(props: {
  option: { label: string; description?: string }
  position: number
  item: QuestionItem
  checked: boolean
  busy: boolean
  onPick: () => void
}) {
  const { option, position, item } = props
  const { label, recommended } = parseRecommendedOption({ text: option.label })
  return (
    <label
      key={option.label}
      className={cn(
        'flex cursor-pointer items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/40',
        'has-[[data-state=checked]]:bg-primary/[0.06] has-[[data-state=checked]]:hover:bg-primary/[0.08]',
        props.busy && 'cursor-not-allowed opacity-50',
      )}
    >
      {item.multiSelect ? (
        <Checkbox
          data-question-option=''
          checked={props.checked}
          onCheckedChange={props.onPick}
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
      <span className='flex min-w-0 flex-1 flex-col gap-1'>
        <span className='flex flex-wrap items-center gap-2'>
          <span className='font-medium text-pretty'>{label}</span>
          {recommended ? (
            <Badge variant='success' className='h-4 px-1.5 text-[10px]'>
              Recommended
            </Badge>
          ) : null}
        </span>
        {option.description ? (
          <span className='text-xs leading-relaxed text-pretty text-muted-foreground'>
            {option.description}
          </span>
        ) : null}
      </span>
      <kbd
        aria-hidden='true'
        className='mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border border-border bg-background/60 font-mono text-[11px] text-muted-foreground'
      >
        {position + 1}
      </kbd>
    </label>
  )
}

function TypedAnswer(props: { typed: string; busy: boolean; onClear: () => void }) {
  const { typed } = props
  return (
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
        onClick={props.onClear}
      >
        <XIcon />
      </Button>
    </div>
  )
}

function QuestionFooter(props: { answers: QuestionAnswers; busy: boolean }) {
  const {
    index,
    last,
    answered,
    chosen,
    typed,
    selected,
    custom,
    setCurrent,
    advance,
    skip,
  } = props.answers
  const count = chosen.length + (typed ? 1 : 0)
  return (
    <div className='flex flex-wrap items-center justify-end gap-2 border-t border-border/60 bg-muted/20 px-4 py-2.5'>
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
      ) : count > 0 ? (
        <span className='me-auto text-xs text-muted-foreground tabular-nums'>
          {count === 1 ? '1 option selected' : `${count} options selected`}
        </span>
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
  )
}
