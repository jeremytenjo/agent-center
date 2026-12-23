import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  DEFAULT_PHONE_ACCESS_SETTINGS,
  phoneAccessSettingsSchema,
  type PhoneAccessSettings,
} from '../../../src/modules/phoneAccess/core/phoneAccessSettings/phoneAccessSettings'

/** Phone access settings and paired devices sit with the other app-wide settings. */
export const phoneAccessFiles = (props: { root: string }) => ({
  settings: join(props.root, '.agent-center', 'phone-access.json'),
  devices: join(props.root, '.agent-center', 'phone-devices.json'),
  pushKeys: join(props.root, '.agent-center', 'phone-push-keys.json'),
})

export function readPhoneAccessSettings(props: { root: string }): {
  settings: PhoneAccessSettings
} {
  try {
    const parsed = phoneAccessSettingsSchema.safeParse(
      JSON.parse(readFileSync(phoneAccessFiles(props).settings, 'utf8')),
    )
    if (parsed.success) return { settings: parsed.data }
  } catch {
    /* A missing or unreadable file means the defaults. */
  }
  return { settings: { ...DEFAULT_PHONE_ACCESS_SETTINGS } }
}

export function writePhoneAccessSettings(props: { root: string; settings: unknown }): {
  settings: PhoneAccessSettings
} {
  const settings = phoneAccessSettingsSchema.parse(props.settings)
  mkdirSync(join(props.root, '.agent-center'), { recursive: true, mode: 0o700 })
  const file = phoneAccessFiles(props).settings
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
  chmodSync(temporary, 0o600)
  renameSync(temporary, file)
  return { settings }
}
