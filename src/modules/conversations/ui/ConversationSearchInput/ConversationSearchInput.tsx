import { SearchIcon } from 'lucide-react'

import { Input } from '@agent-center/components/ui/input'

/** Search box shared by the project and Personal Assistant conversation rails. */
export function ConversationSearchInput(props: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  ariaLabel?: string
}) {
  return (
    <div className='relative shrink-0'>
      <SearchIcon
        aria-hidden='true'
        className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
      />
      <Input
        data-search-input
        type='search'
        aria-label={props.ariaLabel ?? 'Search conversations'}
        placeholder={props.placeholder ?? 'Search conversations…'}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        className='h-8 bg-muted/40 pl-8 text-xs'
      />
    </div>
  )
}
