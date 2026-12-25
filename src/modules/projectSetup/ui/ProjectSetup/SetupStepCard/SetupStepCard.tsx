import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'

import {
  matchSetupOption,
  type SetupStepOption,
} from '../../../lib/projectSetup/matchSetupOption'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'
import { focusIsHeldElsewhere } from '../../../../../utils/lib/focusIsHeldElsewhere/focusIsHeldElsewhere'

export type { SetupStepOption }

/**
 * One setup step in the Project setup conversation, asked by Agent Center
 * itself so it works before any model can answer. A click or a number key picks
 * an option at once; there is no separate Send. Text typed in the composer
 * while the card is open picks the option it names (`typedAnswerRef`), and is
 * sent as an ordinary message when it names none.
 */
export function SetupStepCard(props: {
  question: string
  detail?: string
  options: SetupStepOption[]
  onPick: (id: string) => void
  onBack?: () => void
  busy?: boolean
  error?: string | null
  typedAnswerRef?: MutableRefObject<((text: string) => boolean) | null>
  autoFocus?: boolean
  /** Extra actions beside Back, such as Browse files. */
  actions?: ReactNode
}) {
  const titleId = useId()
  const optionsRef = useRef<HTMLDivElement>(null)
  const { onPick, options, busy } = props

  useEffect(() => {
    if (!props.typedAnswerRef) return
    const ref = props.typedAnswerRef
    ref.current = (text: string) => {
      if (busy) return false
      const id = matchSetupOption({ text, options })
      if (!id) return false
      onPick(id)
      return true
    }
    return () => {
      ref.current = null
    }
  }, [busy, onPick, options, props.typedAnswerRef])

  useEffect(() => {
    if (!props.autoFocus) return
    // A card that appears while the person types elsewhere must not take the caret.
    if (focusIsHeldElsewhere({ within: optionsRef.current })) return
    optionsRef.current
      ?.querySelector<HTMLElement>('[data-setup-option]')
      ?.focus({ preventScroll: true })
  }, [props.autoFocus, props.question])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (busy || event.metaKey || event.ctrlKey || event.altKey) return
    if (
      (event.target as HTMLElement).closest('textarea, input, [contenteditable="true"]')
    )
      return
    const digit = Number(event.key)
    if (Number.isInteger(digit) && digit >= 1 && digit <= options.length) {
      event.preventDefault()
      onPick(options[digit - 1]!.id)
    }
  }

  return (
    <div
      role='group'
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className='flex flex-col gap-3'
    >
      <div className='flex flex-col gap-0.5'>
        <p id={titleId} className='text-sm font-medium text-pretty'>
          {props.question}
        </p>
        <p className='text-xs text-muted-foreground'>Agent Center asks</p>
      </div>
      {props.detail ? (
        <p className='text-xs text-pretty whitespace-pre-wrap text-muted-foreground'>
          {props.detail}
        </p>
      ) : null}
      <div ref={optionsRef} className='flex flex-col gap-1.5'>
        {options.map((option, index) => (
          <Button
            key={option.id}
            type='button'
            variant='outline'
            data-setup-option=''
            aria-keyshortcuts={String(index + 1)}
            disabled={busy}
            onClick={() => onPick(option.id)}
            className='h-auto w-full rounded-lg items-start justify-start gap-3 px-3 py-2.5 text-left font-normal whitespace-normal'
          >
            <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
              <span className='flex flex-wrap items-center gap-2 font-medium'>
                {option.label}
                {option.recommended ? (
                  <Badge variant='secondary'>Recommended</Badge>
                ) : null}
              </span>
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
              {index + 1}
            </kbd>
          </Button>
        ))}
      </div>
      {props.error ? <ErrorMessage size='sm' message={props.error} /> : null}
      {props.onBack || props.actions ? (
        <div className='flex flex-wrap items-center gap-2'>
          {props.onBack ? (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              disabled={busy}
              onClick={props.onBack}
            >
              Back
            </Button>
          ) : null}
          {props.actions}
        </div>
      ) : null}
    </div>
  )
}
