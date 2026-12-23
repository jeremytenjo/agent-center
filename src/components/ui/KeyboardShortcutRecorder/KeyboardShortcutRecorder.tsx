import { RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { CheckIcon, KeyboardIcon, Undo2Icon } from 'lucide-react'

import { cn } from 'cn'
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  bindingFromKeyboardEvent,
  formatShortcut,
  setShortcutCapture,
  shortcutConflict,
  shortcutKeycaps,
  type KeyboardShortcutAction as ShortcutAction,
} from '../../../utils/navigation/keyboardShortcuts/keyboardShortcuts'
import type { KeyboardShortcutActionId } from '../../../schemas/keyboardShortcut.schema'
import { Button } from '../button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../dialog'

type KeyDef = { code: string; label: string; name?: string; units?: number }

function keyboardRows(mac: boolean): KeyDef[][] {
  const modifier = mac
    ? {
        meta: { label: '⌘', name: 'Command' },
        shift: { label: '⇧', name: 'Shift' },
        alt: { label: '⌥', name: 'Option' },
        ctrl: { label: '⌃', name: 'Control' },
      }
    : {
        meta: { label: 'Win', name: 'Windows' },
        shift: { label: 'Shift' },
        alt: { label: 'Alt' },
        ctrl: { label: 'Ctrl', name: 'Control' },
      }
  return [
    [
      { code: 'Escape', label: 'Esc' },
      ...Array.from({ length: 10 }, (_, index) => ({
        code: `Digit${(index + 1) % 10}`,
        label: `${(index + 1) % 10}`,
      })),
      { code: 'Minus', label: '-' },
      { code: 'Equal', label: '=' },
      { code: 'Backspace', label: 'Backspace', units: 2 },
    ],
    [
      { code: 'Tab', label: 'Tab', units: 1.5 },
      ...'QWERTYUIOP'.split('').map((letter) => ({
        code: `Key${letter}`,
        label: letter,
      })),
      { code: 'BracketLeft', label: '[' },
      { code: 'BracketRight', label: ']' },
      { code: 'Backslash', label: '\\', units: 1.5 },
    ],
    [
      { code: 'CapsLock', label: 'Caps', units: 1.75 },
      ...'ASDFGHJKL'.split('').map((letter) => ({
        code: `Key${letter}`,
        label: letter,
      })),
      { code: 'Semicolon', label: ';' },
      { code: 'Quote', label: "'" },
      { code: 'Enter', label: 'Enter', units: 2.25 },
    ],
    [
      { code: 'ShiftLeft', ...modifier.shift, units: 2.25 },
      ...'ZXCVBNM'.split('').map((letter) => ({
        code: `Key${letter}`,
        label: letter,
      })),
      { code: 'Comma', label: ',' },
      { code: 'Period', label: '.' },
      { code: 'Slash', label: '/' },
      { code: 'ShiftRight', ...modifier.shift, units: 2.25 },
    ],
    [
      { code: 'ControlLeft', ...modifier.ctrl, units: 1.5 },
      { code: 'AltLeft', ...modifier.alt, units: 1.5 },
      { code: 'MetaLeft', ...modifier.meta, units: 1.5 },
      { code: 'Space', label: 'Space', units: 5 },
      { code: 'MetaRight', ...modifier.meta, units: 1.5 },
      { code: 'AltRight', ...modifier.alt, units: 1.5 },
      { code: 'ControlRight', ...modifier.ctrl, units: 1.5 },
    ],
  ]
}

function KeyboardModel(props: { pressed: Set<string>; mac: boolean }) {
  const rows = useMemo(() => keyboardRows(props.mac), [props.mac])
  return (
    <div className='overflow-x-auto rounded-xl border border-border bg-muted/20 p-5'>
      <div className='mx-auto w-max' style={{ perspective: '1100px' }}>
        <div
          className='flex flex-col gap-2'
          style={{ transform: 'rotateX(17deg)', transformStyle: 'preserve-3d' }}
        >
          {rows.map((row, rowIndex) => (
            <div key={rowIndex} className='flex gap-2'>
              {row.map((key) => {
                const pressed = props.pressed.has(key.code)
                return (
                  <div
                    key={key.code}
                    aria-hidden='true'
                    className={cn(
                      'flex h-9 items-center justify-center rounded-md border text-[10px] font-medium transition-[background-color,color,transform,box-shadow] duration-75',
                      pressed
                        ? 'border-primary/60 bg-primary text-primary-foreground'
                        : 'border-border bg-card text-muted-foreground',
                    )}
                    style={{
                      width: `${(key.units ?? 1) * 2.2}rem`,
                      transform: pressed ? 'translateY(2px)' : undefined,
                      boxShadow: pressed
                        ? '0 1px 0 var(--border)'
                        : '0 4px 0 var(--border), 0 7px 12px rgb(0 0 0 / 0.28)',
                    }}
                  >
                    <span className='flex items-baseline justify-center gap-1 whitespace-nowrap'>
                      <span className={key.name ? 'text-[11px]' : undefined}>
                        {key.label}
                      </span>
                      {key.name && key.name !== key.label ? (
                        <span className='text-[8px] opacity-70'>{key.name}</span>
                      ) : null}
                    </span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function usePressedKeys(enabled: boolean) {
  const [pressed, setPressed] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!enabled) {
      setPressed(new Set())
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat) return
      if (event.key !== 'Escape') event.preventDefault()
      setPressed((current) => new Set(current).add(event.code))
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      setPressed((current) => {
        const next = new Set(current)
        next.delete(event.code)
        return next
      })
    }
    const clear = (): void => setPressed(new Set())
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', clear)
    }
  }, [enabled])
  return pressed
}

function PressedKeys(props: { pressed: Set<string>; mac: boolean }) {
  const labels = useMemo(() => {
    const names = new Map<string, string>()
    for (const row of keyboardRows(props.mac))
      for (const key of row)
        names.set(key.code, key.name ? `${key.label} ${key.name}` : key.label)
    return [...props.pressed].map((code) => names.get(code) ?? code)
  }, [props.mac, props.pressed])
  return (
    <p className='min-h-4 text-center text-xs text-muted-foreground'>
      {labels.length ? `Pressed: ${labels.join(' · ')}` : 'Press any key to see it here.'}
    </p>
  )
}

export function KeyboardPreviewDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mac: boolean
}) {
  const pressed = usePressedKeys(props.open)
  useEffect(() => {
    if (!props.open) return
    setShortcutCapture({ active: true })
    return () => setShortcutCapture({ active: false })
  }, [props.open])
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[90vh] max-w-3xl overflow-y-auto sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2'>
            <KeyboardIcon className='size-4' />
            3D keyboard
          </DialogTitle>
          <DialogDescription>
            Press keys to see exactly which physical keys you are using. This is useful
            when your keyboard layout differs from the labels.
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-3'>
          <KeyboardModel pressed={pressed} mac={props.mac} />
          <PressedKeys pressed={pressed} mac={props.mac} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function KeyboardShortcutRecorder(props: {
  action: ShortcutAction
  binding: string
  bindings: Record<KeyboardShortcutActionId, string>
  mac: boolean
  saving: boolean
  error: string
  onClose: () => void
  onSave: (binding: string) => Promise<boolean>
}) {
  const [candidate, setCandidate] = useState(props.binding)
  const [pressed, setPressed] = useState<Set<string>>(new Set())
  const onClose = useRef(props.onClose)
  onClose.current = props.onClose
  const inspector = props.action.id === 'code-inspector'
  const conflict = shortcutConflict({
    bindings: props.bindings,
    actionId: props.action.id,
    binding: candidate,
  })
  const canSave = !props.saving && !conflict

  useEffect(() => {
    setShortcutCapture({ active: true })
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing || event.repeat) return
      setPressed((current) => new Set(current).add(event.code))
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose.current()
        return
      }
      if (
        (event.key === 'Backspace' || event.key === 'Delete') &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault()
        event.stopPropagation()
        setCandidate('')
        return
      }
      const binding = bindingFromKeyboardEvent({
        event,
        modifiersOnly: inspector,
      })
      if (binding) setCandidate(binding)
      event.preventDefault()
      event.stopPropagation()
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      setPressed((current) => {
        const next = new Set(current)
        next.delete(event.code)
        return next
      })
    }
    const clear = (): void => setPressed(new Set())
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', clear)
    return () => {
      setShortcutCapture({ active: false })
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', clear)
    }
  }, [inspector])

  const save = async (binding: string): Promise<void> => {
    const saved = await props.onSave(binding)
    if (saved) props.onClose()
  }

  return renderShortcutEditor({
    onClose,
    props,
    inspector,
    candidate,
    pressed,
    conflict,
    save,
    canSave,
  })
}

function renderShortcutEditor({
  onClose,
  props,
  inspector,
  candidate,
  pressed,
  conflict,
  save,
  canSave,
}: {
  onClose: RefObject<() => void>
  props: Parameters<typeof KeyboardShortcutRecorder>[0]
  inspector: boolean
  candidate: string
  pressed: Set<string>
  conflict: ShortcutAction | null
  save: (binding: string) => Promise<void>
  canSave: boolean
}) {
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose.current())}>
      <DialogContent className='max-h-[90vh] max-w-3xl overflow-y-auto sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle>Change shortcut</DialogTitle>
          <DialogDescription>
            {props.action.label}
            {inspector
              ? ' — hold a modifier combination with no letter key while clicking an element.'
              : ' — press a letter or key together with a primary modifier.'}
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-4'>
          <div className='flex min-h-16 items-center justify-center gap-2 rounded-xl border border-border bg-muted/20 px-4 py-3'>
            {candidate ? (
              shortcutKeycaps({
                binding: candidate,
                mac: props.mac,
                named: true,
              }).map((key, index) => (
                <kbd
                  key={`${key}-${index}`}
                  className='rounded-md border border-border bg-card px-2.5 py-1 font-mono text-sm text-foreground shadow-[0_2px_0_var(--border)]'
                >
                  {key}
                </kbd>
              ))
            ) : (
              <span className='text-sm text-muted-foreground'>Unassigned</span>
            )}
          </div>
          <KeyboardModel pressed={pressed} mac={props.mac} />
          <PressedKeys pressed={pressed} mac={props.mac} />
          {conflict ? (
            <p role='alert' className='text-sm text-destructive'>
              {formatShortcut({ binding: candidate, mac: props.mac })} is already used by{' '}
              {conflict.label}.
            </p>
          ) : null}
          {props.error ? (
            <p role='alert' className='text-sm text-destructive'>
              {props.error}
            </p>
          ) : null}
          <p className='text-xs text-muted-foreground'>
            Escape cancels. Backspace clears. Press Save to keep the shortcut.
          </p>
        </div>
        <DialogFooter className='gap-2'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='mr-auto'
            onClick={() => void save(DEFAULT_KEYBOARD_SHORTCUTS[props.action.id])}
            disabled={props.saving}
          >
            <Undo2Icon data-icon='inline-start' />
            Reset
          </Button>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => void save('')}
            disabled={props.saving || candidate === ''}
          >
            Clear
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={() => onClose.current()}
          >
            Cancel
          </Button>
          <Button
            type='button'
            size='sm'
            onClick={() => void save(candidate)}
            disabled={!canSave}
          >
            {props.saving ? 'Saving…' : 'Save'}
            <CheckIcon data-icon='inline-end' />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
