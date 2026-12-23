import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  DEFAULT_PROJECT_WHEEL_SETTINGS,
  projectWheelSettingsSchema,
  type ProjectWheelSettings,
} from '../../../src/modules/projectWheel/core/projectWheelSettings/projectWheelSettings'
import { parseAccelerator } from '../../../src/modules/projectWheel/core/shortcutAccelerator/shortcutAccelerator'

/**
 * The Project Wheel settings sit with Agent Center's other app-wide settings in
 * the global settings root (beside `computer-use.json`), so Agent Center and
 * Agent Center Preview share them.
 */
const settingsFile = (props: { root: string }): string =>
  join(props.root, '.agent-center', 'project-wheel.json')

export function readProjectWheelSettings(props: { root: string }): {
  settings: ProjectWheelSettings
} {
  try {
    const parsed = projectWheelSettingsSchema.safeParse(
      JSON.parse(readFileSync(settingsFile(props), 'utf8')),
    )
    if (parsed.success) return { settings: parsed.data }
  } catch {
    /* A missing or unreadable file means the defaults. */
  }
  return { settings: { ...DEFAULT_PROJECT_WHEEL_SETTINGS } }
}

export function writeProjectWheelSettings(props: { root: string; settings: unknown }): {
  settings: ProjectWheelSettings
} {
  const parsed = projectWheelSettingsSchema.parse(props.settings)
  const settings = {
    enabled: parsed.enabled,
    shortcut:
      parseAccelerator({ accelerator: parsed.shortcut }).accelerator ?? parsed.shortcut,
    openAtLogin: parsed.openAtLogin,
  }
  mkdirSync(join(props.root, '.agent-center'), { recursive: true, mode: 0o700 })
  const file = settingsFile(props)
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
  chmodSync(temporary, 0o600)
  renameSync(temporary, file)
  return { settings }
}
