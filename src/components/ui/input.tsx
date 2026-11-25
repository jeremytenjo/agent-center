import * as React from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { cn } from 'cn'

import { Separator } from './separator'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu'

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
    <div data-slot='input-with-options' className='relative w-full min-w-0'>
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
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={props.disabled}>
          <button
            type='button'
            aria-label='Show options'
            className='absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-xl text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/20 disabled:pointer-events-none disabled:opacity-50'
          >
            <ChevronDownIcon aria-hidden='true' className='size-4' />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side='bottom'
          align='end'
          className='max-h-72 min-w-48 overflow-y-auto'
          onCloseAutoFocus={(event) => {
            // Return focus to the field rather than the button.
            event.preventDefault()
            inputRef.current?.focus()
          }}
        >
          {options.map((option) => {
            const value = optionValue(option)
            const label = typeof option === 'string' ? option : (option.label ?? value)
            const description =
              typeof option === 'string' ? undefined : option.description
            return (
              <DropdownMenuItem
                key={value}
                onSelect={() => {
                  if (inputRef.current) setInputValue(inputRef.current, value)
                }}
              >
                <span className='flex min-w-0 flex-1 flex-col'>
                  <span className='truncate'>{label}</span>
                  {description ? (
                    <span className='truncate text-xs text-muted-foreground'>
                      {description}
                    </span>
                  ) : null}
                </span>
                <CheckIcon
                  aria-hidden='true'
                  className={cn(
                    'size-3.5 shrink-0',
                    value === current ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export { Input }
