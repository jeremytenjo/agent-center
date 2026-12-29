import type { RefObject } from 'react'

import { Input } from '../../../../../components/ui/input'
import { cn } from 'cn'
import type { useEmailCompose } from '../../useEmailCompose/useEmailCompose'

type Compose = ReturnType<typeof useEmailCompose>['compose']

/** The To field, with suggested recipients as a listbox under it. */
export function RecipientField(props: {
  compose: Compose
  /** Where Return goes when it is not picking a suggestion. */
  nextRef: RefObject<HTMLInputElement | null>
}) {
  const { compose } = props
  return (
    <div className='relative'>
      <Input
        autoFocus
        inputMode='email'
        autoCapitalize='none'
        autoCorrect='off'
        autoComplete='off'
        role='combobox'
        aria-autocomplete='list'
        aria-expanded={compose.showSuggestions}
        aria-controls={compose.listboxId}
        aria-activedescendant={
          compose.showSuggestions
            ? `${compose.listboxId}-${compose.highlighted}`
            : undefined
        }
        value={compose.to}
        onChange={(event) => compose.setTo(event.target.value)}
        onFocus={() => compose.setToFocused(true)}
        onBlur={() => compose.setToFocused(false)}
        enterKeyHint='next'
        onKeyDown={(event) => {
          compose.handleToKeyDown({ event })
          // Return moves on to Subject instead of sending a half-written email.
          if (event.key === 'Enter' && !event.defaultPrevented) {
            event.preventDefault()
            props.nextRef.current?.focus()
          }
        }}
        placeholder='To (e.g. alex@example.com)'
        aria-label='To'
        disabled={compose.sending}
      />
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
            <li role='presentation' className='px-2 py-1.5 text-xs text-muted-foreground'>
              {compose.contactHint}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
