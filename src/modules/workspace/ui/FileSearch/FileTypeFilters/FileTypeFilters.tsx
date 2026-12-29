import { Button } from '../../../../../components/ui/button'

/** How many of the most common types get a chip; a chosen type always keeps its chip. */
const SHOWN_TYPES = 8

/**
 * Chips that narrow the file search to one extension: All, then the most
 * common types among the files matching the search, each with its count.
 * Choosing the active type again clears it. Clicks keep focus in the search.
 */
export function FileTypeFilters(props: {
  types: { type: string; count: number }[]
  selected: string | null
  onSelect: (type: string | null) => void
}) {
  const shown = props.types.slice(0, SHOWN_TYPES)
  if (props.selected && !shown.some((entry) => entry.type === props.selected))
    shown.push({
      type: props.selected,
      count: props.types.find((entry) => entry.type === props.selected)?.count ?? 0,
    })
  // One type has nothing to narrow down.
  if (shown.length < 2 && !props.selected) return null
  const chip = (props_: {
    label: string
    count?: number
    active: boolean
    onClick: () => void
  }) => (
    <Button
      key={props_.label}
      type='button'
      size='xs'
      variant={props_.active ? 'secondary' : 'ghost'}
      aria-pressed={props_.active}
      className='shrink-0 font-normal'
      onMouseDown={(event) => event.preventDefault()}
      onClick={props_.onClick}
    >
      {props_.label}
      {props_.count === undefined ? null : (
        <span className='tabular-nums text-muted-foreground'>{props_.count}</span>
      )}
    </Button>
  )
  return (
    <div
      role='group'
      aria-label='File types'
      className='flex items-center gap-1 overflow-x-auto border-b border-border px-2 py-1.5'
    >
      {chip({
        label: 'All',
        active: !props.selected,
        onClick: () => props.onSelect(null),
      })}
      {shown.map((entry) =>
        chip({
          label: `.${entry.type}`,
          count: entry.count,
          active: entry.type === props.selected,
          onClick: () =>
            props.onSelect(entry.type === props.selected ? null : entry.type),
        }),
      )}
    </div>
  )
}
