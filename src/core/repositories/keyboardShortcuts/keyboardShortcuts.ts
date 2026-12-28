import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  keyboardShortcutsResponseSchema,
  type KeyboardShortcutOverrides,
} from '../../../schemas/keyboardShortcut.schema'

/**
 * Shortcuts are personal: one set in Agent Center's global settings, the same
 * in every project. `root` is only the fallback when no global settings root is
 * configured (tests, the CLI outside the desktop app).
 */
function shortcutsDirectory(props: { root: string }): string {
  const globalRoot = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT?.trim()
  return join(globalRoot || props.root, '.agent-center')
}

function shortcutsFile(props: { root: string }): string {
  return join(shortcutsDirectory(props), 'keyboard-shortcuts.json')
}

/**
 * Missing or unreadable files fall back to the app defaults so a broken
 * settings file cannot block the project.
 */
export async function readKeyboardShortcuts(props: {
  root: string
}): Promise<{ shortcuts: KeyboardShortcutOverrides }> {
  try {
    return keyboardShortcutsResponseSchema.parse(
      JSON.parse(await readFile(shortcutsFile(props), 'utf8')),
    )
  } catch {
    return { shortcuts: {} }
  }
}

export async function writeKeyboardShortcuts(props: {
  root: string
  shortcuts: KeyboardShortcutOverrides
}): Promise<{ shortcuts: KeyboardShortcutOverrides }> {
  const body = keyboardShortcutsResponseSchema.parse({ shortcuts: props.shortcuts })
  const directory = shortcutsDirectory(props)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = shortcutsFile(props)
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(body, null, 2), { mode: 0o600 })
  await rename(temporary, file)
  return body
}
