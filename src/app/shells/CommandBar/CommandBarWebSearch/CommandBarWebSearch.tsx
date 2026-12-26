import { useCommandState } from 'cmdk'
import { GlobeIcon } from 'lucide-react'
import {
  CommandEmpty,
  CommandInput,
  CommandShortcut,
} from '../../../../components/ui/command'

/** Command input that triggers web search on Enter when no commands match. */
export function CommandBarSearchInput(props: {
  onSearchWeb: (props: { query: string }) => void
}) {
  const search = useCommandState((state) => state.search)
  const filteredCount = useCommandState((state) => state.filtered.count)

  return (
    <CommandInput
      placeholder='Type a command, post, or tab…'
      onKeyDown={(event) => {
        const query = search.trim()
        if (
          event.key === 'Enter' &&
          !event.nativeEvent.isComposing &&
          filteredCount === 0 &&
          query.length > 0
        ) {
          event.preventDefault()
          event.stopPropagation()
          props.onSearchWeb({ query })
        }
      }}
    />
  )
}

/** Empty state that offers browsing the web with the current query via Google. */
export function CommandBarWebSearchEmpty(props: {
  onSearchWeb: (props: { query: string }) => void
}) {
  const search = useCommandState((state) => state.search)
  const query = search.trim()

  if (!query) {
    return <CommandEmpty>No matching commands.</CommandEmpty>
  }

  return (
    <CommandEmpty className='p-1 text-left'>
      <div className='px-2 py-1.5 text-xs font-medium text-muted-foreground'>
        Browse the web
      </div>
      <button
        type='button'
        onClick={() => props.onSearchWeb({ query })}
        className="flex w-full cursor-default items-center gap-2 rounded-lg bg-muted px-2 py-1.5 text-left text-sm text-foreground outline-hidden hover:bg-muted/80 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
      >
        <GlobeIcon aria-hidden='true' />
        <span className='truncate'>
          Search Google for <span className='font-medium'>&ldquo;{query}&rdquo;</span>
        </span>
        <CommandShortcut>Enter</CommandShortcut>
      </button>
    </CommandEmpty>
  )
}
