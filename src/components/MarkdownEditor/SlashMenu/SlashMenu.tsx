import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'

import { cn } from '../../../lib/utils'
import type { SlashCommand } from '../utils/slashCommands/slashCommands'

export type SlashMenuHandle = { onKeyDown: (event: KeyboardEvent) => boolean }

/** The list the `/` menu shows; arrow keys move, Enter runs the command. */
export const SlashMenu = forwardRef<
  SlashMenuHandle,
  { items: SlashCommand[]; command: (item: SlashCommand) => void }
>(function SlashMenu(props, ref) {
  const [selected, setSelected] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => setSelected(0), [props.items])
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${selected}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (!props.items.length) return false
      if (event.key === 'ArrowDown') {
        setSelected((index) => (index + 1) % props.items.length)
        return true
      }
      if (event.key === 'ArrowUp') {
        setSelected((index) => (index - 1 + props.items.length) % props.items.length)
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = props.items[selected]
        if (item) props.command(item)
        return true
      }
      return false
    },
  }))

  return (
    <div
      ref={list}
      role='listbox'
      aria-label='Insert block'
      className='z-50 flex max-h-72 w-60 flex-col gap-0.5 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md'
    >
      {props.items.length === 0 ? (
        <p className='px-2 py-1.5 text-xs text-muted-foreground'>No matching blocks</p>
      ) : (
        props.items.map((item, index) => (
          <button
            key={item.id}
            type='button'
            role='option'
            data-index={index}
            aria-selected={index === selected}
            className={cn(
              'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm',
              index === selected
                ? 'bg-accent text-accent-foreground'
                : 'hover:bg-accent/60',
            )}
            // Keep the editor selection while choosing.
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setSelected(index)}
            onClick={() => props.command(item)}
          >
            <item.icon
              aria-hidden='true'
              className='size-4 shrink-0 text-muted-foreground'
            />
            <span className='flex min-w-0 flex-col'>
              <span className='truncate'>{item.label}</span>
              {item.description && (
                <span className='truncate text-xs text-muted-foreground'>
                  {item.description}
                </span>
              )}
            </span>
          </button>
        ))
      )}
    </div>
  )
})
