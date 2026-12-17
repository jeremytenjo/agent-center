import { useId, useRef } from 'react'
import { ArrowUp, Square } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import { cn } from '../../../../../lib/utils'

/**
 * Mobile-optimized chat composer for the phone PWA:
 * - Auto-growing textarea via `field-sizing: content` with explicit width and max height
 * - Locked 16px (`text-base`) font size to prevent iOS Safari focus zoom
 * - 40px circular touch targets with `touch-manipulation`
 * - Adaptive safe-area bottom padding (collapses when the virtual keyboard is open)
 * - IME-safe Cmd/Ctrl+Enter submission for external hardware keyboards
 */
export function PhoneComposer(props: {
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  busy: boolean
  stopping: boolean
  disabled: boolean
  keyboardOpen: boolean
}) {
  const inputId = useId()
  const formRef = useRef<HTMLFormElement | null>(null)
  const canSend = !props.disabled && !props.busy && Boolean(props.draft.trim())

  return (
    <form
      ref={formRef}
      className={cn(
        'shrink-0 border-t bg-background/95 px-3 pt-2 backdrop-blur',
        props.keyboardOpen
          ? 'pb-2'
          : 'pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)]',
      )}
      onSubmit={(event) => {
        event.preventDefault()
        if (canSend) props.onSend()
      }}
    >
      <div className='flex items-end gap-2 rounded-2xl border bg-card py-1.5 pr-1.5 pl-3 transition-shadow focus-within:border-ring/40 focus-within:ring-2 focus-within:ring-ring/25'>
        <label htmlFor={inputId} className='sr-only'>
          Message
        </label>
        <textarea
          id={inputId}
          rows={1}
          value={props.draft}
          disabled={props.disabled}
          placeholder={props.busy ? 'The agent is working…' : 'Message the agent…'}
          enterKeyHint='enter'
          autoComplete='off'
          autoCorrect='on'
          autoCapitalize='sentences'
          spellCheck
          className='max-h-36 min-h-10 w-full flex-1 resize-none bg-transparent py-2 text-base leading-6 text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50'
          onChange={(event) => props.onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
            event.preventDefault()
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (canSend) formRef.current?.requestSubmit()
          }}
        />
        {props.busy ? (
          <Button
            type='button'
            size='icon-lg'
            variant='secondary'
            aria-label='Stop'
            disabled={props.stopping}
            onClick={props.onStop}
            className='size-10 shrink-0 touch-manipulation rounded-full'
          >
            <Square className='size-4' />
          </Button>
        ) : (
          <Button
            type='submit'
            size='icon-lg'
            aria-label='Send'
            disabled={!canSend}
            className='size-10 shrink-0 touch-manipulation rounded-full'
          >
            <ArrowUp className='size-5' />
          </Button>
        )}
      </div>
    </form>
  )
}
