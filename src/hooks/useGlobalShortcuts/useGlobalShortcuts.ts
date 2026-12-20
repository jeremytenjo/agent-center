import { useEffect, useRef } from 'react'
import useSWR from 'swr'
import { useHostCapability } from '../../lib/host/hostCapabilities'

import {
  KEYBOARD_SHORTCUT_ACTIONS,
  KEYBOARD_SHORTCUTS_PATH,
  bindingFromKeyboardEvent,
  isEditableTarget,
  isShortcutCaptureActive,
  resolveKeyboardShortcuts,
} from '../../lib/keyboardShortcuts/keyboardShortcuts'
import type {
  KeyboardShortcutActionId,
  KeyboardShortcutsResponse,
} from '../../schemas/keyboardShortcut.schema'
import { apiGet } from '../../utils/api'
import { keyboardShortcutsResponseSchema } from '../../schemas/keyboardShortcut.schema'

export type GlobalShortcutHandlers = Partial<Record<KeyboardShortcutActionId, () => void>>

/**
 * Applies the project's configured shortcuts across Agent Center. Shortcuts
 * are ignored while typing so they never steal keys from editors and inputs.
 */
export function useGlobalShortcuts(props: GlobalShortcutHandlers): void {
  const handlers = useRef(props)
  handlers.current = props
  // Shortcuts are project configuration, which only the Mac reads.
  const shortcuts = useHostCapability('projectConfig.read')
  const { data } = useSWR<KeyboardShortcutsResponse>(
    shortcuts ? KEYBOARD_SHORTCUTS_PATH : null,
    (path: string) => apiGet({ path, schema: keyboardShortcutsResponseSchema }),
  )
  useEffect(() => {
    const bindings = resolveKeyboardShortcuts({ overrides: data?.shortcuts })
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (isShortcutCaptureActive()) return
      const binding = bindingFromKeyboardEvent({ event })
      if (!binding) return
      const action = KEYBOARD_SHORTCUT_ACTIONS.find(
        (candidate) => bindings[candidate.id] === binding,
      )
      if (!action) return
      if (action.id !== 'command-bar' && isEditableTarget(event.target)) return
      const handler = handlers.current[action.id]
      if (!handler) return
      event.preventDefault()
      event.stopPropagation()
      handler()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [data?.shortcuts])
}
