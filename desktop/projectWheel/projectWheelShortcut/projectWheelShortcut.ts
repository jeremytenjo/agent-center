import type { GlobalShortcut } from 'electron'

import { parseAccelerator } from '../../../src/modules/projectWheel/core/shortcutAccelerator/shortcutAccelerator'
import { type ProjectWheelSettings } from '../../../src/modules/projectWheel/core/projectWheelSettings/projectWheelSettings'

export type ShortcutRegistration = { registered: boolean; error?: string }

/**
 * Owns the Project Wheel's one global shortcut. Applying settings replaces the
 * previous registration; only the shortcut it registered is ever unregistered.
 */
export function createProjectWheelShortcut(props: {
  globalShortcut: Pick<GlobalShortcut, 'register' | 'unregister'>
  onPress: () => void
}) {
  let current: string | null = null

  const release = (): void => {
    if (current) props.globalShortcut.unregister(current)
    current = null
  }

  return {
    apply(settings: Pick<ProjectWheelSettings, 'enabled' | 'shortcut'>): {
      registration: ShortcutRegistration
    } {
      release()
      if (!settings.enabled) return { registration: { registered: false } }
      const { accelerator, error } = parseAccelerator({ accelerator: settings.shortcut })
      if (!accelerator)
        return {
          registration: { registered: false, error: error ?? 'Invalid shortcut.' },
        }
      let registered = false
      try {
        registered = props.globalShortcut.register(accelerator, props.onPress)
      } catch (reason) {
        return {
          registration: {
            registered: false,
            error: reason instanceof Error ? reason.message : String(reason),
          },
        }
      }
      if (!registered)
        return {
          registration: {
            registered: false,
            error:
              'Another app, or the other Agent Center build, already uses this shortcut. Choose a different one.',
          },
        }
      current = accelerator
      return { registration: { registered: true } }
    },
    dispose(): void {
      release()
    },
  }
}
