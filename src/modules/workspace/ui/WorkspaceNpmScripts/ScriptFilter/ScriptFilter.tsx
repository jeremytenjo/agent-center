import type { RefObject } from 'react'
import { SearchIcon, XIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import { Input } from '../../../../../components/ui/input'

/** The NPM scripts filter field; arrow keys move into the list. */
export function ScriptFilter(props: {
  filter: RefObject<HTMLInputElement | null>
  query: string
  setQuery: (query: string) => void
  listId: string
  onFirst: () => void
  onLast: () => void
  onEnter: () => void
}) {
  const { filter, query, setQuery, listId } = props
  return (
    <div className='relative mt-3'>
      <SearchIcon
        aria-hidden='true'
        className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
      />
      <Input
        ref={filter}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder='Filter scripts'
        aria-label='Filter npm scripts'
        aria-controls={listId}
        spellCheck={false}
        className='h-8 pr-8 pl-8 text-xs'
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            props.onFirst()
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            props.onLast()
          } else if (event.key === 'Enter') {
            event.preventDefault()
            props.onEnter()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            if (query) setQuery('')
            else event.currentTarget.blur()
          }
        }}
      />
      {query ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Clear filter'
          title='Clear filter'
          onClick={() => {
            setQuery('')
            filter.current?.focus()
          }}
          className='absolute top-1/2 right-1 -translate-y-1/2'
        >
          <XIcon className='size-3.5' />
        </Button>
      ) : null}
    </div>
  )
}
