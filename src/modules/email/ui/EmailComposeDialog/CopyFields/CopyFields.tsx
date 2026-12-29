import { useEffect, useId, useRef, useState, type RefObject } from 'react'

import { Button } from '../../../../../components/ui/button'
import { Input } from '../../../../../components/ui/input'
import type { useEmailCompose } from '../../useEmailCompose/useEmailCompose'

type Compose = ReturnType<typeof useEmailCompose>['compose']
type Copy = 'cc' | 'bcc'

const labels: Record<Copy, string> = { cc: 'Cc', bcc: 'Bcc' }

/**
 * Cc and Bcc stay out of the way: each is a small toggle in the To field
 * until it is used, then a one-line field under To. A field with a saved
 * draft value starts open. Return in a field moves to the next one.
 */
export function useCopyFields(props: {
  compose: Compose
  subjectRef: RefObject<HTMLInputElement | null>
}) {
  const id = useId()
  const { copies } = props.compose
  const [opened, setOpened] = useState<Record<Copy, boolean>>({ cc: false, bcc: false })
  const [focus, setFocus] = useState<Copy | null>(null)
  const refs = {
    cc: useRef<HTMLInputElement | null>(null),
    bcc: useRef<HTMLInputElement | null>(null),
  }
  const open: Record<Copy, boolean> = {
    cc: opened.cc || Boolean(copies.cc),
    bcc: opened.bcc || Boolean(copies.bcc),
  }
  useEffect(() => {
    if (!focus) return
    refs[focus].current?.focus()
    setFocus(null)
    // `refs` is rebuilt each render; the field to focus is all that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus])
  /** The first open field after `from`, or Subject. */
  const next = (from: 'to' | Copy) => {
    const order: Copy[] = from === 'to' ? ['cc', 'bcc'] : from === 'cc' ? ['bcc'] : []
    const target = order.find((copy) => open[copy])
    ;(target ? refs[target] : props.subjectRef).current?.focus()
  }
  const toggles = (['cc', 'bcc'] as const)
    .filter((copy) => !open[copy])
    .map((copy) => (
      <Button
        key={copy}
        type='button'
        variant='ghost'
        size='xs'
        className='text-muted-foreground'
        aria-label={`Add ${labels[copy]}`}
        disabled={props.compose.sending}
        onClick={() => {
          setOpened((current) => ({ ...current, [copy]: true }))
          setFocus(copy)
        }}
      >
        {labels[copy]}
      </Button>
    ))
  const fields = (['cc', 'bcc'] as const)
    .filter((copy) => open[copy])
    .map((copy) => {
      const fieldId = `${id}-${copy}`
      const error = props.compose.fieldErrors[copy]
      return (
        <div key={copy} className='space-y-1'>
          <label htmlFor={fieldId} className='block text-xs font-medium'>
            {labels[copy]}
          </label>
          <Input
            id={fieldId}
            ref={refs[copy]}
            value={copies[copy]}
            onChange={(event) =>
              (copy === 'cc' ? copies.setCc : copies.setBcc)(event.target.value)
            }
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${fieldId}-error` : undefined}
            inputMode='email'
            autoCapitalize='none'
            autoCorrect='off'
            autoComplete='off'
            enterKeyHint='next'
            disabled={props.compose.sending}
            onKeyDown={(event) => {
              if (
                event.key !== 'Enter' ||
                event.nativeEvent.isComposing ||
                event.keyCode === 229
              )
                return
              event.preventDefault()
              next(copy)
            }}
          />
          {error && (
            <p id={`${fieldId}-error`} className='text-xs text-destructive'>
              {error}
            </p>
          )}
        </div>
      )
    })
  return { toggles: toggles.length ? toggles : null, fields, next }
}
