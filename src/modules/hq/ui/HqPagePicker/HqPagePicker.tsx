import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../../../components/ui/command'

export type HqPickerItem = { id: string; label: string; hint?: string }

/** A searchable list in a dialog, for linking a page or embedding a chart. */
export function HqPagePicker(props: {
  open: boolean
  title: string
  placeholder: string
  emptyText: string
  items: HqPickerItem[]
  onOpenChange: (open: boolean) => void
  onPick: (item: HqPickerItem) => void
}) {
  return (
    <CommandDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.title}
      description={props.placeholder}
    >
      <CommandInput placeholder={props.placeholder} />
      <CommandList>
        <CommandEmpty>{props.emptyText}</CommandEmpty>
        {props.items.map((item) => (
          <CommandItem
            key={item.id}
            value={`${item.label} ${item.id}`}
            onSelect={() => props.onPick(item)}
          >
            <span className='truncate'>{item.label}</span>
            {item.hint && (
              <span className='ml-auto truncate text-xs text-muted-foreground'>
                {item.hint}
              </span>
            )}
          </CommandItem>
        ))}
      </CommandList>
    </CommandDialog>
  )
}
