import { defaultFilter, useCommandState } from 'cmdk'
import { GlobeIcon } from 'lucide-react'
import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandShortcut,
} from '../../../../components/ui/command'

const WEB_SEARCH_ITEM_VALUE = '__command_bar_web_search__'

/** Keeps the web-search item matched at the lowest score so it always sorts to the bottom. */
export function commandBarFilter(
  value: string,
  search: string,
  keywords?: string[],
): number {
  if (value === WEB_SEARCH_ITEM_VALUE) {
    return search.trim().length > 0 ? 1e-9 : 0
  }
  return defaultFilter(value, search, keywords)
}

/** Command input for the command bar. */
export function CommandBarSearchInput() {
  return <CommandInput placeholder='Type a command, post, or tab…' />
}

/** Empty state shown when no commands match and there is no web-search query. */
export function CommandBarWebSearchEmpty() {
  return <CommandEmpty>No matching commands.</CommandEmpty>
}

/** Always-available bottom group that searches Google for the current query. */
export function CommandBarWebSearchGroup(props: {
  onSearchWeb: (props: { query: string }) => void
}) {
  const search = useCommandState((state) => state.search)
  const filteredCount = useCommandState((state) => state.filtered.count)
  const query = search.trim()

  if (!query) return null

  return (
    <CommandGroup
      forceMount
      heading='Browse the web'
      className={filteredCount > 1 ? 'mt-1 border-t border-border pt-1' : undefined}
    >
      <CommandItem
        forceMount
        value={WEB_SEARCH_ITEM_VALUE}
        onSelect={() => props.onSearchWeb({ query })}
      >
        <GlobeIcon aria-hidden='true' />
        <span className='truncate'>
          Search Google for <span className='font-medium'>&ldquo;{query}&rdquo;</span>
        </span>
        <CommandShortcut>Enter</CommandShortcut>
      </CommandItem>
    </CommandGroup>
  )
}
