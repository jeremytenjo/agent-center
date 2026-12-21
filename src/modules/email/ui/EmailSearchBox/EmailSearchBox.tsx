import type { RefObject } from 'react'
import { Loader2Icon, SearchIcon, XIcon } from 'lucide-react'

import { Input } from '../../../../components/ui/input'
import { cn } from '../../../../lib/utils'
import type { EmailSearch } from '../useEmailSearch/useEmailSearch'

/** Clears the query, filters and agent, and forgets the stored search. */
export function resetEmailSearch(search: EmailSearch): void {
  search.clear()
  search.clearFilters()
  search.leaveAgent()
  search.forget()
}

/** The search field every shell uses: typing opens search, Escape or × closes it. */
export function EmailSearchBox(props: {
  search: EmailSearch
  inputRef: RefObject<HTMLInputElement | null>
  /** Whether search is open, which shows the close button. */
  open: boolean
  onOpen: () => void
  onClose: () => void
  autoFocus?: boolean
  className?: string
}) {
  const { search } = props
  return (
    <form
      role='search'
      className={cn('relative min-w-0 flex-1', props.className)}
      onSubmit={(event) => {
        event.preventDefault()
        search.runQuery(search.query)
      }}
    >
      {search.searching ? (
        <Loader2Icon
          aria-hidden='true'
          className='pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin'
        />
      ) : (
        <SearchIcon
          aria-hidden='true'
          className='pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground'
        />
      )}
      <Input
        ref={props.inputRef}
        data-search-input
        type='search'
        maxLength={200}
        autoFocus={props.autoFocus}
        value={search.query}
        onFocus={props.onOpen}
        onChange={(event) => {
          search.setQuery(event.target.value)
          props.onOpen()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          props.onClose()
        }}
        placeholder='Search messages…'
        aria-label='Search mail'
        className='h-8 rounded-full pr-8 pl-8 text-xs [&::-webkit-search-cancel-button]:hidden'
      />
      {props.open ? (
        <button
          type='button'
          aria-label='Close search'
          title='Close search (Esc)'
          onClick={props.onClose}
          className='absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground'
        >
          <XIcon className='size-3.5' />
        </button>
      ) : null}
    </form>
  )
}
