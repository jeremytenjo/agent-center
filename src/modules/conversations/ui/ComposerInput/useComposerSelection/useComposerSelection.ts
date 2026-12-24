import type { KeyboardEvent, RefObject } from 'react'
import type { ComposerCommand } from '../ComposerInput'
import type { ComposerMenuItem, ComposerTrigger } from '../composerMenu/composerMenu'
import type { useComposerSuggestions } from '../useComposerSuggestions/useComposerSuggestions'

/** Inserting or running the chosen suggestion, and the keys that move through the list. */
export function useComposerSelection(props: {
  trigger: ComposerTrigger | null
  setTrigger: (trigger: ComposerTrigger | null) => void
  suggestions: ReturnType<typeof useComposerSuggestions>
  value: string
  onChange: (value: string) => void
  onCommand: (command: ComposerCommand) => void
  mentionedFiles?: string[]
  onMentionFile?: (path: string) => void
  inputRef: RefObject<HTMLTextAreaElement | null>
}) {
  const { suggestions } = props
  const close = (): void => {
    props.setTrigger(null)
    suggestions.setItems([])
    suggestions.setLoading(false)
  }

  const select = (item: ComposerMenuItem): void => {
    const trigger = props.trigger
    if (!trigger) return
    const before = props.value.slice(0, trigger.start)
    const after = props.value.slice(trigger.end)
    if (item.kind === 'command') {
      props.onChange(before + after)
      close()
      props.onCommand(item.command)
      window.requestAnimationFrame(() => {
        props.inputRef.current?.focus()
        props.inputRef.current?.setSelectionRange(before.length, before.length)
      })
      return
    }
    if (item.kind === 'file' && props.onMentionFile) {
      props.onChange(before + after)
      if (!props.mentionedFiles?.includes(item.path)) props.onMentionFile(item.path)
      close()
      const caret = before.length
      window.requestAnimationFrame(() => {
        props.inputRef.current?.focus()
        props.inputRef.current?.setSelectionRange(caret, caret)
      })
      return
    }
    const insertion = item.kind === 'file' ? `@${item.path} ` : `$${item.name} `
    const next = before + insertion + after
    props.onChange(next)
    close()
    const caret = before.length + insertion.length
    window.requestAnimationFrame(() => {
      props.inputRef.current?.focus()
      props.inputRef.current?.setSelectionRange(caret, caret)
    })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!props.trigger || suggestions.items.length === 0) {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.currentTarget.form?.requestSubmit()
      }
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      suggestions.setActiveIndex((current) => (current + 1) % suggestions.items.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      suggestions.setActiveIndex(
        (current) => (current - 1 + suggestions.items.length) % suggestions.items.length,
      )
      return
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      const item =
        suggestions.items[Math.min(suggestions.activeIndex, suggestions.items.length - 1)]
      if (item) select(item)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  return { close, select, handleKeyDown }
}
