import * as React from 'react'
import { CheckIcon, ChevronDownIcon, SearchIcon } from 'lucide-react'
import * as PopoverPrimitive from './popover'
import { cn } from 'cn'

import { Separator } from './separator'

/** A suggested value: a plain string, or a value with its own label and hint. */
export type InputOption = string | { value: string; label?: string; description?: string }

const inputClassName =
  'h-9 w-full min-w-0 rounded-xl border border-transparent bg-muted/40 px-3 py-1 text-base transition-[background-color,border-color,box-shadow] outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring/30 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/20 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted/20 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm'

const optionValue = (option: InputOption): string =>
  typeof option === 'string' ? option : option.value

/**
 * Write a value the way typing would, so the caller's own `onChange` runs for
 * controlled and uncontrolled inputs alike.
 */
function setInputValue(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
    input,
    value,
  )
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const optionParts = (
  option: InputOption,
): { value: string; label: string; description?: string } =>
  typeof option === 'string'
    ? { value: option, label: option }
    : {
        value: option.value,
        label: option.label ?? option.value,
        description: option.description,
      }

/**
 * The options button and its popover: a search field over a filtered list.
 * Arrow keys move the highlight, Enter chooses, Escape closes.
 */
function InputOptions(props: {
  options: InputOption[]
  current: string | undefined
  disabled?: boolean
  /** The field the popover lines up under; it opens at the field's width. */
  field: React.RefObject<HTMLDivElement | null>
  onChoose: (value: string) => void
  onClose: () => void
}) {
  const [open, setOpen] = React.useState(false)
  const [width, setWidth] = React.useState<number | undefined>()
  const [query, setQuery] = React.useState('')
  const [active, setActive] = React.useState(0)
  const listRef = React.useRef<HTMLUListElement | null>(null)
  const listId = React.useId()
  const needle = query.trim().toLowerCase()
  const matches = props.options
    .map(optionParts)
    .filter(
      (option) =>
        !needle ||
        [option.value, option.label, option.description ?? '']
          .join(' ')
          .toLowerCase()
          .includes(needle),
    )
  const close = (): void => {
    setOpen(false)
    // Return focus to the field now. Radix's own return of focus runs a moment
    // after closing, and a quick reopen would then lose the search field's focus.
    props.onClose()
  }
  const choose = (value: string): void => {
    props.onChoose(value)
    close()
  }
  React.useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          close()
          return
        }
        setOpen(true)
        setWidth(props.field.current?.offsetWidth)
        setQuery('')
        const selected = props.options.findIndex(
          (option) => optionValue(option) === props.current,
        )
        setActive(Math.max(0, selected))
      }}
    >
      <PopoverPrimitive.Trigger asChild disabled={props.disabled}>
        <button
          type='button'
          aria-label='Show options'
          className='absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-xl text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/20 disabled:pointer-events-none disabled:opacity-50'
        >
          <ChevronDownIcon aria-hidden='true' className='size-4' />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side='bottom'
          align='end'
          sideOffset={4}
          className='z-50 flex max-h-80 max-w-[calc(100vw-2rem)] min-w-64 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl'
          style={width ? { width } : undefined}
          // close() already returned focus to the field.
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <div className='relative border-b border-border p-1'>
            <SearchIcon
              aria-hidden='true'
              className='pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground'
            />
            <input
              autoFocus
              type='text'
              role='combobox'
              aria-label='Search options'
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
              placeholder='Search'
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActive(0)
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setActive((index) =>
                    Math.max(0, Math.min(matches.length - 1, index + 1)),
                  )
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setActive((index) => Math.max(0, index - 1))
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  const match = matches[active]
                  if (match) choose(match.value)
                }
              }}
              className='h-8 w-full rounded-lg bg-transparent pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground'
            />
          </div>
          {renderOptions({ listRef, listId, matches, props, setActive, choose, active })}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}

function renderOptions({
  listRef,
  listId,
  matches,
  props,
  setActive,
  choose,
  active,
}: {
  listRef: React.RefObject<HTMLUListElement | null>
  listId: string
  matches: { value: string; label: string; description?: string }[]
  props: Parameters<typeof InputOptions>[0]
  setActive: React.Dispatch<React.SetStateAction<number>>
  choose: (value: string) => void
  active: number
}) {
  return (
    <ul
      ref={listRef}
      id={listId}
      role='listbox'
      aria-label='Options'
      className='min-h-0 flex-1 overflow-y-auto p-1'
    >
      {matches.length === 0 ? (
        <li className='px-2 py-6 text-center text-xs text-muted-foreground'>
          No matches
        </li>
      ) : (
        matches.map((option, index) => (
          <li
            key={option.value}
            id={`${listId}-${index}`}
            data-index={index}
            role='option'
            aria-selected={option.value === props.current}
            onMouseMove={() => setActive(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(option.value)}
            className={cn(
              'flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm select-none',
              index === active && 'bg-muted text-foreground',
            )}
          >
            <span className='flex min-w-0 flex-1 flex-col'>
              <span className='truncate'>{option.label}</span>
              {option.description ? (
                <span className='truncate text-xs text-muted-foreground'>
                  {option.description}
                </span>
              ) : null}
            </span>
            <CheckIcon
              aria-hidden='true'
              className={cn(
                'size-3.5 shrink-0',
                option.value === props.current ? 'opacity-100' : 'opacity-0',
              )}
            />
          </li>
        ))
      )}
    </ul>
  )
}
/**
 * A text input. With `options`, a button inside the field's end opens a list
 * of suggestions; choosing one replaces the field's value. Typing still works.
 */
function Input({
  className,
  type,
  options,
  ref,
  ...props
}: React.ComponentProps<'input'> & { options?: InputOption[] }) {
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const fieldRef = React.useRef<HTMLDivElement | null>(null)
  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    },
    [ref],
  )

  if (!options?.length)
    return (
      <input
        ref={ref}
        type={type}
        data-slot='input'
        className={cn(inputClassName, className)}
        {...props}
      />
    )

  const current = typeof props.value === 'string' ? props.value : undefined
  return (
    <div
      ref={fieldRef}
      data-slot='input-with-options'
      className='relative w-full min-w-0'
    >
      <input
        ref={setRefs}
        type={type}
        data-slot='input'
        className={cn(inputClassName, 'pr-11', className)}
        {...props}
      />
      <Separator
        orientation='vertical'
        className='pointer-events-none absolute top-1/2 right-9 h-4 -translate-y-1/2'
      />
      <InputOptions
        options={options}
        current={current}
        disabled={props.disabled}
        field={fieldRef}
        onChoose={(value) => {
          if (inputRef.current) setInputValue(inputRef.current, value)
        }}
        onClose={() => inputRef.current?.focus()}
      />
    </div>
  )
}

export { Input }
