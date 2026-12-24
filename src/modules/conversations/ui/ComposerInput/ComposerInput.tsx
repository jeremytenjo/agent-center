import { useEffect, useId, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { cn } from 'cn'
import { menuHeader, triggerFor, type ComposerTrigger } from './composerMenu/composerMenu'
import { focusIsHeldElsewhere } from '../../../../utils/lib/focusIsHeldElsewhere/focusIsHeldElsewhere'
import { useComposerSelection } from './useComposerSelection/useComposerSelection'
import { useComposerSuggestions } from './useComposerSuggestions/useComposerSuggestions'
import {
  MentionedFiles,
  SuggestionMenu,
  useAutoResize,
} from './ComposerInputParts/ComposerInputParts'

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
  const suggestions = useComposerSuggestions({
    trigger,
    availableCommands: props.availableCommands,
  })
  const { items, loading, activeIndex, setActiveIndex } = suggestions

  const setInputRef = (element: HTMLTextAreaElement | null): void => {
    inputRef.current = element
    if (props.textareaRef) props.textareaRef.current = element
  }
  useAutoResize({ inputRef, value: props.value })
  useEffect(() => {
    if (!props.autoFocus || props.disabled) return
    // The composer re-enables as chat state loads; taking focus then would close
    // an open popover or menu and pull the caret out of another field.
    if (focusIsHeldElsewhere({ within: inputRef.current })) return
    inputRef.current?.focus()
  }, [props.autoFocus, props.disabled])

  const header = useMemo(() => menuHeader({ kind: trigger?.kind }), [trigger?.kind])

  const { select, handleKeyDown } = useComposerSelection({
    trigger,
    setTrigger,
    suggestions,
    value: props.value,
    onChange: props.onChange,
    onCommand: props.onCommand,
    mentionedFiles: props.mentionedFiles,
    onMentionFile: props.onMentionFile,
    inputRef,
  })

  const handleChange = (value: string, caret: number): void => {
    props.onChange(value)
    setTrigger(props.suggestionsDisabled ? null : triggerFor(value, caret))
  }

  return (
    <div
      className={cn(
        'relative flex min-w-0 flex-1 flex-col gap-1.5',
        props.wrapperClassName,
      )}
    >
      {props.mentionedFiles?.length ? (
        <MentionedFiles paths={props.mentionedFiles} onRemove={props.onRemoveMention} />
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
        <SuggestionMenu
          listId={listId}
          trigger={trigger}
          header={header}
          loading={loading}
          items={items}
          activeIndex={activeIndex}
          setActiveIndex={setActiveIndex}
          select={select}
        />
      ) : null}
    </div>
  )
}
