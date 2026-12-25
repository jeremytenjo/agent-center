import { useCallback, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { KeyboardIcon, Undo2Icon } from 'lucide-react'

import {
  KeyboardPreviewDialog,
  KeyboardShortcutRecorder,
} from '../../components/ui/KeyboardShortcutRecorder/KeyboardShortcutRecorder'
import { Badge } from '../../components/ui/Ui'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { ErrorMessage } from '../../components/ui/ErrorMessage/ErrorMessage'
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  KEYBOARD_SHORTCUT_ACTIONS,
  KEYBOARD_SHORTCUTS_PATH,
  isMacPlatform,
  resolveKeyboardShortcuts,
  shortcutKeycaps,
} from '../../utils/navigation/keyboardShortcuts/keyboardShortcuts'
import {
  type KeyboardShortcutActionId,
  type KeyboardShortcutOverrides,
  type KeyboardShortcutsResponse,
  keyboardShortcutsResponseSchema,
} from '../../schemas/keyboardShortcut.schema'
import { apiGet, apiPost } from '../../utils/api/api/api'

/** One shortcut: what it does, its keys, and a reset when it is customized. */
function ShortcutRow(props: {
  action: (typeof KEYBOARD_SHORTCUT_ACTIONS)[number]
  binding: string
  custom: boolean
  mac: boolean
  saving: boolean
  onEdit: () => void
  onReset: () => void
}) {
  const { action, custom } = props
  const keycaps = shortcutKeycaps({ binding: props.binding, mac: props.mac, named: true })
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
        <p className='mt-1 text-xs text-muted-foreground'>{action.description}</p>
      </div>
      <div className='flex shrink-0 items-center gap-2'>
        <Button
          type='button'
          variant='outline'
          size='sm'
          className='min-w-36 justify-center'
          disabled={props.saving}
          aria-label={`Change ${action.label} shortcut`}
          onClick={props.onEdit}
        >
          {keycaps.length ? (
            <span className='flex items-center gap-1'>
              {keycaps.map((key, index) => (
                <kbd
                  key={`${key}-${index}`}
                  className='rounded-lg border border-border/70 bg-background/60 px-1.5 py-0.5 font-mono text-[11px] leading-none text-foreground'
                >
                  {key}
                </kbd>
              ))}
            </span>
          ) : (
            <span className='text-xs text-muted-foreground'>Unassigned</span>
          )}
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={`Reset ${action.label} shortcut`}
          title='Reset to default'
          className={custom ? undefined : 'invisible'}
          disabled={props.saving || !custom}
          onClick={props.onReset}
        >
          <Undo2Icon className='size-3.5' />
        </Button>
      </div>
    </div>
  )
}

/** The project's shortcut overrides, saved with a short-lived confirmation. */
function useShortcutOverrides() {
  const { data, isLoading, mutate } = useSWR<KeyboardShortcutsResponse>(
    KEYBOARD_SHORTCUTS_PATH,
    (path: string) => apiGet({ path, schema: keyboardShortcutsResponseSchema }),
  )
  const overrides = data?.shortcuts ?? {}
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
    async (next: KeyboardShortcutOverrides): Promise<boolean> => {
      setSaving(true)
      setError('')
      try {
        const result = await apiPost({
          schema: keyboardShortcutsResponseSchema,
          path: KEYBOARD_SHORTCUTS_PATH,
          body: { shortcuts: next },
        })
        await mutate(result, false)
        setSaved(true)
        if (savedTimer.current) clearTimeout(savedTimer.current)
        savedTimer.current = setTimeout(() => setSaved(false), 1800)
        return true
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure))
        return false
      } finally {
        setSaving(false)
      }
    },
    [mutate],
  )

  const saveBinding = useCallback(
    async (actionId: KeyboardShortcutActionId, binding: string): Promise<boolean> => {
      const next = { ...overrides }
      if (binding === DEFAULT_KEYBOARD_SHORTCUTS[actionId]) delete next[actionId]
      else next[actionId] = binding
      return persist(next)
    },
    [overrides, persist],
  )

  return {
    data,
    isLoading,
    overrides,
    saving,
    error,
    setError,
    saved,
    setSaved,
    persist,
    saveBinding,
  }
}

export function KeyboardShortcutsSettings() {
  const {
    data,
    isLoading,
    overrides,
    saving,
    error,
    setError,
    saved,
    setSaved,
    persist,
    saveBinding,
  } = useShortcutOverrides()
  const bindings = resolveKeyboardShortcuts({ overrides })
  const mac = isMacPlatform()
  const [editing, setEditing] = useState<KeyboardShortcutActionId | null>(null)
  const [keyboardOpen, setKeyboardOpen] = useState(false)

  if (!data)
    return (
      <p className='text-sm text-muted-foreground'>
        {isLoading ? 'Loading keyboard shortcuts…' : 'Could not load keyboard shortcuts.'}
      </p>
    )

  const editingAction = editing
    ? KEYBOARD_SHORTCUT_ACTIONS.find((action) => action.id === editing)
    : undefined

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
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => setKeyboardOpen(true)}
          >
            <KeyboardIcon data-icon='inline-start' />
            3D keyboard
          </Button>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={saving || Object.keys(overrides).length === 0}
            onClick={() => {
              setError('')
              void persist({})
            }}
          >
            Restore defaults
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className='divide-y divide-border p-0'>
          {KEYBOARD_SHORTCUT_ACTIONS.map((action) => (
            <ShortcutRow
              key={action.id}
              action={action}
              binding={bindings[action.id] ?? ''}
              custom={Object.prototype.hasOwnProperty.call(overrides, action.id)}
              mac={mac}
              saving={saving}
              onEdit={() => {
                setError('')
                setSaved(false)
                setEditing(action.id)
              }}
              onReset={() =>
                void saveBinding(action.id, DEFAULT_KEYBOARD_SHORTCUTS[action.id])
              }
            />
          ))}
        </CardContent>
      </Card>

      {error && !editing ? <ErrorMessage message={error} /> : null}
      {saved ? (
        <p role='status' className='text-xs text-success'>
          Shortcuts saved.
        </p>
      ) : null}
      <p className='text-xs text-muted-foreground'>
        Click a shortcut to record a new one. Press a primary modifier (⌘ on macOS, Ctrl
        elsewhere) or Alt together with a key; Inspect element takes modifier keys only.
        Escape cancels, and Backspace clears. Open the 3D keyboard to see which physical
        keys you are pressing.
      </p>

      {editingAction ? (
        <KeyboardShortcutRecorder
          action={editingAction}
          binding={bindings[editingAction.id] ?? ''}
          bindings={bindings}
          mac={mac}
          saving={saving}
          error={error}
          onClose={() => setEditing(null)}
          onSave={(binding) => saveBinding(editingAction.id, binding)}
        />
      ) : null}
      <KeyboardPreviewDialog
        open={keyboardOpen}
        onOpenChange={setKeyboardOpen}
        mac={mac}
      />
    </div>
  )
}
