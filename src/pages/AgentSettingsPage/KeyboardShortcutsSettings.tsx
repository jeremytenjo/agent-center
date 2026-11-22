import { useCallback, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { Undo2Icon } from 'lucide-react'

import { Badge } from '../../components/ui/Ui'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  KEYBOARD_SHORTCUT_ACTIONS,
  KEYBOARD_SHORTCUTS_PATH,
  bindingFromKeyboardEvent,
  formatShortcut,
  isMacPlatform,
  resolveKeyboardShortcuts,
  setShortcutCapture,
  shortcutConflict,
} from '../../lib/keyboardShortcuts/keyboardShortcuts'
import type {
  KeyboardShortcutActionId,
  KeyboardShortcutOverrides,
  KeyboardShortcutsResponse,
} from '../../schemas/keyboardShortcut.schema'
import { apiGet, apiPost } from '../../utils/api'

export function KeyboardShortcutsSettings() {
  const { data, isLoading, mutate } = useSWR<KeyboardShortcutsResponse>(
    KEYBOARD_SHORTCUTS_PATH,
    (path: string) => apiGet<KeyboardShortcutsResponse>({ path }),
  )
  const overrides = data?.shortcuts ?? {}
  const bindings = resolveKeyboardShortcuts({ overrides })
  const mac = isMacPlatform()
  const [recording, setRecording] = useState<KeyboardShortcutActionId | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current)
    },
    [],
  )

  const persist = useCallback(
    async (next: KeyboardShortcutOverrides): Promise<void> => {
      setSaving(true)
      setError('')
      try {
        const result = await apiPost<KeyboardShortcutsResponse>({
          path: KEYBOARD_SHORTCUTS_PATH,
          body: { shortcuts: next },
        })
        await mutate(result, false)
        setSaved(true)
        if (savedTimer.current) clearTimeout(savedTimer.current)
        savedTimer.current = setTimeout(() => setSaved(false), 1800)
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure))
      } finally {
        setSaving(false)
      }
    },
    [mutate],
  )

  useEffect(() => {
    if (!recording) return
    setShortcutCapture({ active: true })
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      if (event.key === 'Escape') {
        setRecording(null)
        setError('')
        return
      }
      if (
        (event.key === 'Backspace' || event.key === 'Delete') &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const next = { ...overrides, [recording]: '' }
        setRecording(null)
        setError('')
        void persist(next)
        return
      }
      const binding = bindingFromKeyboardEvent({ event })
      if (!binding) return
      const effective = resolveKeyboardShortcuts({ overrides })
      if (effective[recording] === binding) {
        setRecording(null)
        return
      }
      const conflict = shortcutConflict({
        bindings: effective,
        actionId: recording,
        binding,
      })
      if (conflict) {
        setError(
          `${formatShortcut({ binding, mac })} is already used by ${conflict.label}.`,
        )
        return
      }
      const next = { ...overrides }
      if (binding === DEFAULT_KEYBOARD_SHORTCUTS[recording]) delete next[recording]
      else next[recording] = binding
      setRecording(null)
      setError('')
      void persist(next)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      setShortcutCapture({ active: false })
    }
  }, [mac, overrides, persist, recording])

  const resetAction = (actionId: KeyboardShortcutActionId): void => {
    const next = { ...overrides }
    delete next[actionId]
    setRecording(null)
    setError('')
    void persist(next)
  }

  if (!data)
    return (
      <p className='text-sm text-muted-foreground'>
        {isLoading ? 'Loading keyboard shortcuts…' : 'Could not load keyboard shortcuts.'}
      </p>
    )

  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='flex flex-col gap-1'>
          <h2 className='text-sm font-medium'>Global shortcuts</h2>
          <p className='max-w-2xl text-sm text-muted-foreground'>
            Apply across Agent Center project pages and are ignored while typing. Saved
            for this project.
          </p>
        </div>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={saving || Object.keys(overrides).length === 0}
          onClick={() => {
            setRecording(null)
            setError('')
            void persist({})
          }}
        >
          Restore defaults
        </Button>
      </div>

      <Card>
        <CardContent className='divide-y divide-border p-0'>
          {KEYBOARD_SHORTCUT_ACTIONS.map((action) => {
            const binding = bindings[action.id] ?? ''
            const custom = Object.prototype.hasOwnProperty.call(overrides, action.id)
            const recordingAction = recording === action.id
            return (
              <div
                key={action.id}
                className='flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between'
              >
                <div className='min-w-0'>
                  <div className='flex flex-wrap items-center gap-2'>
                    <p className='text-sm font-medium'>{action.label}</p>
                    {action.desktopOnly ? <Badge tone='neutral'>Desktop</Badge> : null}
                    {custom ? <Badge tone='info'>Custom</Badge> : null}
                  </div>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    {action.description}
                  </p>
                </div>
                <div className='flex shrink-0 items-center gap-2'>
                  <Button
                    type='button'
                    variant={recordingAction ? 'secondary' : 'outline'}
                    size='sm'
                    className='min-w-36 justify-center font-mono text-xs'
                    disabled={saving}
                    aria-label={`Change ${action.label} shortcut`}
                    aria-pressed={recordingAction}
                    onClick={() => {
                      setError('')
                      setSaved(false)
                      setRecording(action.id)
                    }}
                  >
                    {recordingAction ? 'Press keys…' : formatShortcut({ binding, mac })}
                  </Button>
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon-sm'
                    aria-label={`Reset ${action.label} shortcut`}
                    title='Reset to default'
                    className={custom ? undefined : 'invisible'}
                    disabled={saving || !custom}
                    onClick={() => resetAction(action.id)}
                  >
                    <Undo2Icon className='size-3.5' />
                  </Button>
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>

      {error ? (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      ) : null}
      {saved ? (
        <p role='status' className='text-xs text-success'>
          Shortcuts saved.
        </p>
      ) : null}
      <p className='text-xs text-muted-foreground'>
        Click a shortcut and press a combination with a primary modifier (⌘ on macOS, Ctrl
        elsewhere) or Alt. Escape cancels, and Backspace clears a shortcut.
      </p>
    </div>
  )
}
