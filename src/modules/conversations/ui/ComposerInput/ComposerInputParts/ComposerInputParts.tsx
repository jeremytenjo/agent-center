import { useEffect, type RefObject } from 'react'
import {
  CommandIcon,
  FileIcon,
  FileTextIcon,
  Loader2Icon,
  SparklesIcon,
  XIcon,
} from 'lucide-react'
import { cn } from 'cn'
import {
  fileName,
  type ComposerMenuItem,
  type ComposerTrigger,
  type menuHeader,
} from '../composerMenu/composerMenu'

/** Grows the textarea with its text up to 160px, then scrolls. */
export function useAutoResize(props: {
  inputRef: RefObject<HTMLTextAreaElement | null>
  value: string
}) {
  const { inputRef } = props
  const resize = (): void => {
    const element = inputRef.current
    if (!element) return
    element.style.height = 'auto'
    const next = Math.min(Math.max(element.scrollHeight, 40), 160)
    element.style.height = `${next}px`
    element.style.overflowY = element.scrollHeight > 160 ? 'auto' : 'hidden'
  }

  useEffect(() => {
    resize()
  }, [props.value])
  useEffect(() => {
    const element = inputRef.current
    if (!element) return
    let lastWidth = 0
    const observer = new ResizeObserver(() => {
      if (!inputRef.current || inputRef.current.clientWidth === lastWidth) return
      lastWidth = inputRef.current.clientWidth
      resize()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
}

export function MentionedFiles(props: {
  paths: string[]
  onRemove?: (path: string) => void
}) {
  return (
    <div className='flex flex-wrap gap-1 px-0.5'>
      {props.paths.map((path) => (
        <span
          key={path}
          className='group inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 pr-1 pl-1.5 text-xs text-info'
        >
          <FileTextIcon aria-hidden='true' className='size-3.5 shrink-0' />
          <span className='truncate' title={path}>
            {fileName(path)}
          </span>
          {props.onRemove ? (
            <button
              type='button'
              aria-label={`Remove ${fileName(path)}`}
              title={`Remove ${fileName(path)}`}
              onClick={() => props.onRemove?.(path)}
              className='rounded-sm p-0.5 text-info/70 transition-colors hover:text-info'
            >
              <XIcon className='size-3' />
            </button>
          ) : null}
        </span>
      ))}
    </div>
  )
}

function MenuItemButton(props: {
  item: ComposerMenuItem
  id: string
  active: boolean
  onActivate: () => void
  onSelect: () => void
}) {
  const { item } = props
  const itemActive = props.active
  return (
    <button
      id={props.id}
      type='button'
      role='option'
      aria-selected={itemActive}
      onMouseEnter={props.onActivate}
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onSelect}
      className={cn(
        'flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors',
        itemActive ? 'bg-muted text-foreground' : 'hover:bg-muted/60',
      )}
    >
      {item.kind === 'file' ? (
        <FileIcon
          aria-hidden='true'
          className='mt-0.5 size-3.5 shrink-0 text-muted-foreground'
        />
      ) : item.kind === 'skill' ? (
        <SparklesIcon
          aria-hidden='true'
          className='mt-0.5 size-3.5 shrink-0 text-muted-foreground'
        />
      ) : (
        <CommandIcon
          aria-hidden='true'
          className='mt-0.5 size-3.5 shrink-0 text-muted-foreground'
        />
      )}
      <span className='flex min-w-0 flex-1 flex-col'>
        <span
          className={cn(
            'truncate text-xs',
            item.kind === 'command' ? 'font-mono' : 'font-medium',
          )}
        >
          {item.kind === 'skill'
            ? `$${item.label}`
            : item.kind === 'file'
              ? item.label
              : item.label}
        </span>
        <span className='truncate text-[11px] text-muted-foreground'>
          {item.kind === 'file' ? item.description || item.path : item.description}
        </span>
      </span>
    </button>
  )
}

export function SuggestionMenu(props: {
  listId: string
  trigger: ComposerTrigger
  header: NonNullable<ReturnType<typeof menuHeader>>
  loading: boolean
  items: ComposerMenuItem[]
  activeIndex: number
  setActiveIndex: (index: number) => void
  select: (item: ComposerMenuItem) => void
}) {
  const { listId, trigger, header, loading, items, activeIndex } = props
  return (
    <div
      className='absolute bottom-full left-0 z-50 mb-2 w-full overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl'
      role='listbox'
      id={listId}
      aria-label={`${header.label} suggestions`}
    >
      <div className='flex items-center gap-1.5 border-b border-border/70 px-3 py-2'>
        <header.icon aria-hidden='true' className='size-3.5 text-muted-foreground' />
        <span className='text-xs font-medium'>{header.label}</span>
        <span className='truncate text-[11px] text-muted-foreground'>{header.hint}</span>
        {loading ? (
          <Loader2Icon
            aria-hidden='true'
            className='ml-auto size-3 animate-spin text-muted-foreground'
          />
        ) : null}
      </div>
      <div className='max-h-64 overflow-y-auto p-1'>
        {loading && items.length === 0 ? (
          <p className='px-2 py-4 text-center text-xs text-muted-foreground'>
            Searching…
          </p>
        ) : items.length === 0 ? (
          <p className='px-2 py-4 text-center text-xs text-muted-foreground'>
            {trigger.kind === 'file'
              ? 'No matching files.'
              : trigger.kind === 'skill'
                ? 'No matching skills.'
                : 'No matching commands or skills.'}
          </p>
        ) : (
          items.map((item, index) => (
            <MenuItemButton
              key={item.key}
              item={item}
              id={`${listId}-${item.key}`}
              active={index === activeIndex}
              onActivate={() => props.setActiveIndex(index)}
              onSelect={() => props.select(item)}
            />
          ))
        )}
      </div>
    </div>
  )
}
