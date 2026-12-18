import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, MutableRefObject } from 'react'
import {
  AtSignIcon,
  CommandIcon,
  DollarSignIcon,
  FileIcon,
  FileTextIcon,
  Loader2Icon,
  SparklesIcon,
  XIcon,
} from 'lucide-react'

import { apiGet } from '../../utils/api'
import { cn } from '../../lib/utils'

export type ComposerCommand =
  | 'model'
  | 'source-control'
  | 'new-agent'
  | 'clear'
  | 'attach'
  | 'settings'
  | 'feature'
  | 'review'
  | 'plan'
  | 'summarize'

type TriggerKind = 'file' | 'skill' | 'command'
type ComposerTrigger = {
  kind: TriggerKind
  query: string
  start: number
  end: number
}
type ComposerMenuItem =
  | {
      kind: 'file'
      key: string
      path: string
      label: string
      description: string
    }
  | {
      kind: 'skill'
      key: string
      name: string
      label: string
      description: string
    }
  | {
      kind: 'command'
      key: string
      command: ComposerCommand
      label: string
      description: string
    }

const commands: {
  command: ComposerCommand
  label: string
  description: string
}[] = [
  {
    command: 'model',
    label: '/model',
    description: 'Open the model and effort picker',
  },
  {
    command: 'source-control',
    label: '/source-control',
    description: 'Review, commit, and push changes',
  },
  {
    command: 'new-agent',
    label: '/new-agent',
    description: 'Start another agent for this feature',
  },
  {
    command: 'attach',
    label: '/attach',
    description: 'Attach files or an image',
  },
  { command: 'clear', label: '/clear', description: 'Clear the current draft' },
  {
    command: 'feature',
    label: '/feature',
    description: 'Open this feature page',
  },
  {
    command: 'review',
    label: '/review',
    description: 'Template: review the current changes',
  },
  {
    command: 'plan',
    label: '/plan',
    description: 'Template: break work into a plan',
  },
  {
    command: 'summarize',
    label: '/summarize',
    description: 'Template: summarize state and next steps',
  },
  {
    command: 'settings',
    label: '/settings',
    description: 'Open AI provider settings',
  },
]

const triggerFor = (value: string, caret: number): ComposerTrigger | null => {
  const before = value.slice(0, caret)
  const match = /(^|\s)([@$/])([^\s]*)$/.exec(before)
  if (!match) return null
  const prefix = match[2]
  const kind: TriggerKind = prefix === '@' ? 'file' : prefix === '$' ? 'skill' : 'command'
  return {
    kind,
    query: match[3] ?? '',
    start: caret - match[0].length + match[1].length,
    end: caret,
  }
}

/** True while focus sits in an open overlay or another editable field. */
const focusIsHeldElsewhere = (props: { input: HTMLTextAreaElement | null }): boolean => {
  if (typeof document === 'undefined') return false
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return false
  if (active === props.input) return false
  if (
    active.closest(
      '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]',
    )
  )
    return true
  return (
    active.isContentEditable ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLInputElement &&
      !['button', 'checkbox', 'radio', 'submit', 'reset'].includes(active.type))
  )
}

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const fileDirectory = (path: string): string =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

export function ComposerInput(props: {
  value: string
  onChange: (value: string) => void
  onCommand: (command: ComposerCommand) => void
  suggestionsDisabled?: boolean
  availableCommands?: ComposerCommand[]
  placeholder?: string
  ariaLabel?: string
  id?: string
  className?: string
  wrapperClassName?: string
  disabled?: boolean
  maxLength?: number
  mentionedFiles?: string[]
  onMentionFile?: (path: string) => void
  onRemoveMention?: (path: string) => void
  textareaRef?: MutableRefObject<HTMLTextAreaElement | null>
  autoFocus?: boolean
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const [trigger, setTrigger] = useState<ComposerTrigger | null>(null)
  const [items, setItems] = useState<ComposerMenuItem[]>([])
  const [loading, setLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const setInputRef = (element: HTMLTextAreaElement | null): void => {
    inputRef.current = element
    if (props.textareaRef) props.textareaRef.current = element
  }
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
    if (!props.autoFocus || props.disabled) return
    // The composer re-enables as chat state loads; taking focus then would close
    // an open popover or menu and pull the caret out of another field.
    if (focusIsHeldElsewhere({ input: inputRef.current })) return
    inputRef.current?.focus()
  }, [props.autoFocus, props.disabled])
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

  useEffect(() => {
    if (!trigger) {
      setItems([])
      setLoading(false)
      return
    }
    const fetchSkills = (): Promise<ComposerMenuItem[]> =>
      apiGet<{ skills: { name: string; description: string }[] }>({
        path: '/api/composer/skills',
      }).then((result) =>
        result.skills
          .filter(
            (skill) =>
              !trigger.query ||
              `${skill.name} ${skill.description}`
                .toLowerCase()
                .includes(trigger.query.toLowerCase()),
          )
          .map((skill): ComposerMenuItem => ({
            kind: 'skill',
            key: `skill:${skill.name}`,
            name: skill.name,
            label: skill.name,
            description: skill.description,
          })),
      )
    let cancelled = false
    let commandItems: ComposerMenuItem[] = []
    if (trigger.kind === 'command') {
      const needle = trigger.query.toLowerCase()
      commandItems = commands
        .filter(
          (item) =>
            (!props.availableCommands ||
              props.availableCommands.includes(item.command)) &&
            (!needle || item.label.toLowerCase().includes(needle)),
        )
        .map((item) => ({
          kind: 'command',
          key: `command:${item.command}`,
          ...item,
        }))
      setItems(commandItems)
      setActiveIndex(0)
    }
    const timer = window.setTimeout(() => {
      setLoading(true)
      const request =
        trigger.kind === 'file'
          ? apiGet<{ files: { path: string }[] }>({
              path: `/api/composer/files?q=${encodeURIComponent(trigger.query)}`,
            }).then((result) =>
              result.files.map((file): ComposerMenuItem => ({
                kind: 'file',
                key: `file:${file.path}`,
                path: file.path,
                label: fileName(file.path),
                description: fileDirectory(file.path),
              })),
            )
          : fetchSkills()
      void request
        .then((next) => {
          if (cancelled) return
          if (trigger.kind === 'command') {
            // Commands are already listed; skills follow them, so keep the selection.
            setItems([...commandItems, ...next])
            return
          }
          setItems(next)
          setActiveIndex(0)
        })
        .catch(() => {
          if (!cancelled) setItems(commandItems)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [trigger?.kind, trigger?.query])

  const header = useMemo(() => {
    if (trigger?.kind === 'file')
      return {
        icon: AtSignIcon,
        label: 'Files',
        hint: 'Mention a workspace file',
      }
    if (trigger?.kind === 'skill')
      return {
        icon: DollarSignIcon,
        label: 'Skills',
        hint: 'Invoke a workspace skill',
      }
    if (trigger?.kind === 'command')
      return {
        icon: CommandIcon,
        label: 'Commands',
        hint: 'Run a command or invoke a skill',
      }
    return null
  }, [trigger?.kind])

  const close = (): void => {
    setTrigger(null)
    setItems([])
    setLoading(false)
  }

  const select = (item: ComposerMenuItem): void => {
    if (!trigger) return
    const before = props.value.slice(0, trigger.start)
    const after = props.value.slice(trigger.end)
    if (item.kind === 'command') {
      props.onChange(before + after)
      close()
      props.onCommand(item.command)
      window.requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.setSelectionRange(before.length, before.length)
      })
      return
    }
    if (item.kind === 'file' && props.onMentionFile) {
      props.onChange(before + after)
      if (!props.mentionedFiles?.includes(item.path)) props.onMentionFile(item.path)
      close()
      const caret = before.length
      window.requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.setSelectionRange(caret, caret)
      })
      return
    }
    const insertion = item.kind === 'file' ? `@${item.path} ` : `$${item.name} `
    const next = before + insertion + after
    props.onChange(next)
    close()
    const caret = before.length + insertion.length
    window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.setSelectionRange(caret, caret)
    })
  }

  const handleChange = (value: string, caret: number): void => {
    props.onChange(value)
    setTrigger(props.suggestionsDisabled ? null : triggerFor(value, caret))
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!trigger || items.length === 0) {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.currentTarget.form?.requestSubmit()
      }
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((current) => (current + 1) % items.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((current) => (current - 1 + items.length) % items.length)
      return
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      const item = items[Math.min(activeIndex, items.length - 1)]
      if (item) select(item)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  return (
    <div
      className={cn(
        'relative flex min-w-0 flex-1 flex-col gap-1.5',
        props.wrapperClassName,
      )}
    >
      {props.mentionedFiles?.length ? (
        <div className='flex flex-wrap gap-1 px-0.5'>
          {props.mentionedFiles.map((path) => (
            <span
              key={path}
              className='group inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 pr-1 pl-1.5 text-xs text-info'
            >
              <FileTextIcon aria-hidden='true' className='size-3.5 shrink-0' />
              <span className='truncate' title={path}>
                {fileName(path)}
              </span>
              {props.onRemoveMention ? (
                <button
                  type='button'
                  aria-label={`Remove ${fileName(path)}`}
                  title={`Remove ${fileName(path)}`}
                  onClick={() => props.onRemoveMention?.(path)}
                  className='rounded-sm p-0.5 text-info/70 transition-colors hover:text-info'
                >
                  <XIcon className='size-3' />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
      <textarea
        ref={setInputRef}
        id={props.id}
        value={props.value}
        rows={1}
        onChange={(event) =>
          handleChange(
            event.target.value,
            event.target.selectionStart ?? event.target.value.length,
          )
        }
        onSelect={(event) =>
          setTrigger(
            props.suggestionsDisabled
              ? null
              : triggerFor(
                  props.value,
                  event.currentTarget.selectionStart ?? props.value.length,
                ),
          )
        }
        onKeyDown={handleKeyDown}
        maxLength={props.maxLength}
        disabled={props.disabled}
        aria-label={props.ariaLabel}
        aria-autocomplete='list'
        aria-controls={trigger ? listId : undefined}
        aria-activedescendant={
          trigger && items[activeIndex]
            ? `${listId}-${items[activeIndex].key}`
            : undefined
        }
        placeholder={props.placeholder}
        className={cn(
          'flex w-full resize-none rounded-lg border border-input bg-transparent px-3 py-2 text-sm leading-relaxed break-words outline-none placeholder:text-muted-foreground focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50',
          props.className,
        )}
        autoComplete='off'
      />
      {trigger && header ? (
        <div
          className='absolute bottom-full left-0 z-50 mb-2 w-full overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl'
          role='listbox'
          id={listId}
          aria-label={`${header.label} suggestions`}
        >
          <div className='flex items-center gap-1.5 border-b border-border/70 px-3 py-2'>
            <header.icon aria-hidden='true' className='size-3.5 text-muted-foreground' />
            <span className='text-xs font-medium'>{header.label}</span>
            <span className='truncate text-[11px] text-muted-foreground'>
              {header.hint}
            </span>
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
              items.map((item, index) => {
                const itemActive = index === activeIndex
                return (
                  <button
                    key={item.key}
                    id={`${listId}-${item.key}`}
                    type='button'
                    role='option'
                    aria-selected={itemActive}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => select(item)}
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
                        {item.kind === 'file'
                          ? item.description || item.path
                          : item.description}
                      </span>
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
