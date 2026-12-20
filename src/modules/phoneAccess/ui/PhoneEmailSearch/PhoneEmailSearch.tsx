import { useEffect, useRef } from 'react'
import { Loader2Icon, SearchIcon, XIcon } from 'lucide-react'

import type { EmailThreadSummary } from '../../../../schemas/email.schema'
import {
  EmailSearchFilters,
  EmailSearchResults,
  PHONE_EMAIL_SEARCH_STORAGE,
  useEmailSearch,
} from '../../../email/ui'

/** Full-screen email search for the phone: the shared search with a touch field and Cancel. */
export function PhoneEmailSearch(props: {
  accountId: string
  accountLabel: string
  loadedThreads: EmailThreadSummary[]
  contactPhotoEmails?: ReadonlySet<string>
  onClose: () => void
}) {
  const search = useEmailSearch({
    accountId: props.accountId,
    loadedThreads: props.loadedThreads,
    storage: PHONE_EMAIL_SEARCH_STORAGE,
  })
  const inputRef = useRef<HTMLInputElement>(null)

  const close = (): void => {
    search.forget()
    props.onClose()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-label='Search email'
      className='fixed inset-0 z-40 flex flex-col bg-background motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150'
    >
      <div
        aria-hidden='true'
        className='h-[max(env(safe-area-inset-top,0px),12px)] shrink-0 bg-background'
      />
      <div className='flex shrink-0 flex-col gap-3 border-b pt-3 pr-[max(env(safe-area-inset-right,0px),0.75rem)] pb-3 pl-[max(env(safe-area-inset-left,0px),0.75rem)]'>
        <form
          role='search'
          className='flex items-center gap-2'
          onSubmit={(event) => {
            event.preventDefault()
            search.runQuery(search.query)
            inputRef.current?.blur()
          }}
        >
          <label className='flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3.5 focus-within:ring-2 focus-within:ring-ring'>
            {search.searching ? (
              <Loader2Icon
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground motion-safe:animate-spin'
              />
            ) : (
              <SearchIcon
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground'
              />
            )}
            <input
              ref={inputRef}
              autoFocus
              type='search'
              inputMode='search'
              enterKeyHint='search'
              autoComplete='off'
              autoCorrect='off'
              autoCapitalize='off'
              spellCheck={false}
              maxLength={200}
              aria-label={`Search ${props.accountLabel}`}
              placeholder={`Search ${props.accountLabel}`}
              value={search.query}
              onChange={(event) => search.setQuery(event.target.value)}
              className='min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden'
            />
            {search.query ? (
              <button
                type='button'
                aria-label='Clear search'
                onClick={() => {
                  search.clear()
                  inputRef.current?.focus()
                }}
                className='-mr-1.5 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-full bg-muted-foreground/25 text-foreground'
              >
                <XIcon className='size-3.5' />
              </button>
            ) : null}
          </label>
          <button
            type='button'
            onClick={close}
            className='h-11 shrink-0 touch-manipulation px-1 text-sm font-medium text-primary'
          >
            Cancel
          </button>
        </form>
        <EmailSearchFilters search={search} className='-mx-3 px-3' />
      </div>

      <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain'>
        <div className='p-3 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]'>
          <EmailSearchResults
            search={search}
            accountId={props.accountId}
            contactPhotoEmails={props.contactPhotoEmails}
            onQueryChosen={() => inputRef.current?.blur()}
          />
        </div>
      </div>
    </div>
  )
}
