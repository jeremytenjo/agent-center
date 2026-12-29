import { useId, useState, type ReactNode } from 'react'

import { Input } from '../../../../../components/ui/input'
import { cn } from 'cn'
import type { useEmailCompose } from '../../useEmailCompose/useEmailCompose'

type Compose = ReturnType<typeof useEmailCompose>['compose']

/** The To field, with suggested recipients as a listbox under it. */
export function RecipientField(props: {
  compose: Compose
  /** Moves on when Return is not picking a suggestion. */
  onNext: () => void
  /** Controls at the field's right edge, such as the Cc and Bcc toggles. */
  trailing?: ReactNode
}) {
  const { compose } = props
  const id = useId()
  const [touched, setTouched] = useState(false)
  const error = touched ? compose.fieldErrors.to : null
  return (
    <div className='relative space-y-1'>
      <label htmlFor={id} className='block text-xs font-medium'>
        To
      </label>
      <div className='relative'>
        <Input
          id={id}
          autoFocus
          inputMode='email'
          autoCapitalize='none'
          autoCorrect='off'
          autoComplete='off'
          role='combobox'
          aria-autocomplete='list'
          aria-expanded={compose.showSuggestions}
          aria-controls={compose.showSuggestions ? compose.listboxId : undefined}
          aria-required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          aria-activedescendant={
            compose.showSuggestions && compose.highlighted >= 0
              ? `${compose.listboxId}-${compose.highlighted}`
              : undefined
          }
          value={compose.to}
          onChange={(event) => compose.setTo(event.target.value)}
          onFocus={() => compose.setToFocused(true)}
          onBlur={() => {
            compose.setToFocused(false)
            setTouched(true)
          }}
          enterKeyHint='next'
          onKeyDown={(event) => {
            compose.handleToKeyDown({ event })
            // Return moves to the next field instead of sending a half-written email.
            if (
              event.key === 'Enter' &&
              !event.defaultPrevented &&
              !event.nativeEvent.isComposing &&
              event.keyCode !== 229
            ) {
              event.preventDefault()
              props.onNext()
            }
          }}
          placeholder='alex@example.com'
          disabled={compose.sending}
          className={cn(props.trailing ? 'pr-24' : undefined)}
        />
        {props.trailing ? (
          <div className='absolute inset-y-0 right-1 flex items-center gap-0.5'>
            {props.trailing}
          </div>
        ) : null}
        {compose.showSuggestions && (
          <ul
            id={compose.listboxId}
            role='listbox'
            aria-label='Suggested recipients'
            className='absolute inset-x-0 top-full z-50 mt-1 flex max-h-64 flex-col overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md'
          >
            {compose.suggestions.map((suggestion, index) => (
              <li
                key={suggestion.email}
                id={`${compose.listboxId}-${index}`}
                role='option'
                aria-selected={index === compose.highlighted}
                // Keep focus in the input so the keyboard stays open on phones.
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => compose.setActiveSuggestion(index)}
                onClick={() => compose.pickSuggestion({ email: suggestion.email })}
                className={cn(
                  'flex min-h-11 cursor-pointer flex-col justify-center rounded-sm px-2 py-1.5 text-sm',
                  index === compose.highlighted && 'bg-accent text-accent-foreground',
                )}
              >
                <span className='truncate'>{suggestion.name || suggestion.email}</span>
                {suggestion.name && (
                  <span className='truncate text-xs text-muted-foreground'>
                    {suggestion.email}
                  </span>
                )}
              </li>
            ))}
            {compose.contactHint && (
              <li
                role='presentation'
                className='px-2 py-1.5 text-xs text-muted-foreground'
              >
                {compose.contactHint}
              </li>
            )}
          </ul>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className='text-xs text-destructive'>
          {error}
        </p>
      )}
    </div>
  )
}
