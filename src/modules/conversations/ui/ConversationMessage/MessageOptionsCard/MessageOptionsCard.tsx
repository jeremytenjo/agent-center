import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRightIcon } from 'lucide-react'
import { cn } from 'cn'

import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Card } from '../../../../../components/ui/card'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { Input } from '../../../../../components/ui/input'
import {
  formatOptionSelectionReply,
  type ParsedMessageOption,
  type ParsedMessageOptions,
} from '../../../lib/parseMessageOptions/parseMessageOptions'

/**
 * Interactive checklist card rendered inside the latest agent chat message
 * when the agent presents a list of options to choose from.
 */
export function MessageOptionsCard(props: {
  parsed: ParsedMessageOptions
  disabled?: boolean
  onSubmit: (replyText: string) => void
}) {
  const { parsed, disabled = false } = props
  const titleId = useId()
  const otherInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [otherChecked, setOtherChecked] = useState(false)
  const [otherText, setOtherText] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const busy = disabled || submitted
  const selectedOptions = parsed.options.filter((option) =>
    selectedIds.includes(option.id),
  )
  const trimmedOther = otherChecked ? otherText.trim() : ''
  const selectionCount = selectedOptions.length + (trimmedOther ? 1 : 0)
  const canSubmit = !busy && selectionCount > 0

  const toggleOption = (id: string): void => {
    if (busy) return
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }

  const toggleOther = (checked: boolean): void => {
    if (busy) return
    setOtherChecked(checked)
    if (checked) {
      window.setTimeout(() => otherInputRef.current?.focus(), 0)
    }
  }

  const handleSubmit = (): void => {
    if (!canSubmit) return
    const { text } = formatOptionSelectionReply({
      selected: selectedOptions,
      customText: trimmedOther,
    })
    if (!text) return
    setSubmitted(true)
    props.onSubmit(text)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (busy || event.metaKey || event.ctrlKey || event.altKey) return
    const target = event.target as HTMLElement
    if (target.closest('input, textarea, [contenteditable="true"]')) return
    const digit = Number(event.key)
    if (Number.isInteger(digit) && digit >= 1 && digit <= parsed.options.length) {
      event.preventDefault()
      toggleOption(parsed.options[digit - 1].id)
    }
  }

  const countLabel =
    selectionCount === 0
      ? 'Select one or more options'
      : selectionCount === 1
        ? '1 option selected'
        : `${selectionCount} options selected`

  return (
    <Card
      size='sm'
      role='group'
      aria-labelledby={titleId}
      data-message-options-card=''
      onKeyDown={handleKeyDown}
      className='gap-0 overflow-hidden py-0'
    >
      <div className='flex flex-col gap-1 border-b border-border/60 px-4 py-3'>
        <p id={titleId} className='text-sm font-medium text-pretty text-foreground'>
          {parsed.prompt}
        </p>
        <p className='text-xs text-pretty text-muted-foreground'>
          {parsed.subtitle ?? 'Select one or more options to continue.'}
        </p>
      </div>

      <div className='flex flex-col divide-y divide-border/60'>
        {parsed.options.map((option, index) => (
          <OptionChecklistRow
            key={option.id}
            option={option}
            position={index}
            checked={selectedIds.includes(option.id)}
            disabled={busy}
            onToggle={() => toggleOption(option.id)}
          />
        ))}
        <OtherOptionRow
          checked={otherChecked}
          value={otherText}
          disabled={busy}
          inputRef={otherInputRef}
          onToggle={toggleOther}
          onChange={setOtherText}
          onSubmit={handleSubmit}
        />
      </div>

      <div className='flex items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-4 py-2.5'>
        <span className='text-xs text-muted-foreground tabular-nums'>{countLabel}</span>
        <Button type='button' size='sm' disabled={!canSubmit} onClick={handleSubmit}>
          <span>{submitted ? 'Sending…' : 'Continue'}</span>
          <ArrowRightIcon aria-hidden='true' className='size-3.5' />
        </Button>
      </div>
    </Card>
  )
}

function OptionChecklistRow(props: {
  option: ParsedMessageOption
  position: number
  checked: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const { option, position, checked, disabled } = props
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/40',
        checked && 'bg-primary/[0.06] hover:bg-primary/[0.08]',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <Checkbox
        data-option-checkbox=''
        checked={checked}
        onCheckedChange={props.onToggle}
        disabled={disabled}
        aria-keyshortcuts={position < 9 ? String(position + 1) : undefined}
        className='mt-0.5'
      />
      <span className='flex min-w-0 flex-1 flex-col gap-1'>
        <span className='flex flex-wrap items-center gap-2'>
          <span className='font-medium text-pretty text-foreground'>{option.label}</span>
          {option.recommended ? (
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
      {position < 9 ? (
        <kbd
          aria-hidden='true'
          className='mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border border-border bg-background/60 font-mono text-[11px] text-muted-foreground'
        >
          {position + 1}
        </kbd>
      ) : null}
    </label>
  )
}

function OtherOptionRow(props: {
  checked: boolean
  value: string
  disabled: boolean
  inputRef: React.RefObject<HTMLInputElement | null>
  onToggle: (checked: boolean) => void
  onChange: (value: string) => void
  onSubmit: () => void
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 px-4 py-3 transition-colors',
        props.checked && 'bg-primary/[0.06]',
      )}
    >
      <label
        className={cn(
          'flex cursor-pointer items-center gap-3 text-sm',
          props.disabled && 'cursor-not-allowed opacity-60',
        )}
      >
        <Checkbox
          checked={props.checked}
          onCheckedChange={(value) => props.onToggle(value === true)}
          disabled={props.disabled}
        />
        <span className='font-medium text-foreground'>Other</span>
      </label>
      {props.checked ? (
        <div className='pl-7'>
          <Input
            ref={props.inputRef}
            value={props.value}
            disabled={props.disabled}
            placeholder='Describe another approach…'
            aria-label='Other option'
            className='h-8 text-xs'
            onChange={(event) => props.onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                props.onSubmit()
              }
            }}
          />
        </div>
      ) : null}
    </div>
  )
}
