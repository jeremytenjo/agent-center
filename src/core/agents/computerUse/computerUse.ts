import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'
import { existsSync, readFileSync } from 'node:fs'
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  computerUseSettingsSchema,
  type ComputerUseSettings,
  type ComputerUseStatus,
} from '../../../schemas/computerUse.schema'
import { globalProviderRoot } from '../providerSource/providerSource'

/**
 * Computer use is provided by the pinned `open-computer-use` package: a stdio
 * MCP server every agent runtime can load, so it works the same for every
 * provider. These are the native executables it ships, per platform.
 */
const EXECUTABLES: Record<string, string[]> = {
  'darwin-arm64': ['Open Computer Use.app', 'Contents', 'MacOS', 'OpenComputerUse'],
  'darwin-x64': ['Open Computer Use.app', 'Contents', 'MacOS', 'OpenComputerUse'],
  'linux-arm64': ['linux', 'arm64', 'open-computer-use'],
  'linux-x64': ['linux', 'amd64', 'open-computer-use'],
  'win32-arm64': ['windows', 'arm64', 'open-computer-use.exe'],
  'win32-x64': ['windows', 'amd64', 'open-computer-use.exe'],
}

export function computerUseExecutable(props: {
  home: string
  platform?: NodeJS.Platform
  arch?: string
}): { executable: string | null } {
  const segments =
    EXECUTABLES[`${props.platform ?? process.platform}-${props.arch ?? process.arch}`]
  if (!segments) return { executable: null }
  const executable = join(
    props.home,
    'node_modules',
    'open-computer-use',
    'dist',
    ...segments,
  )
  return { executable: existsSync(executable) ? executable : null }
}

const settingsFile = (props: { root: string }): string =>
  join(projectDataDirectory({ root: props.root }), 'computer-use.json')

/** Off unless the user turned it on in the desktop app's settings. */
export function readComputerUseSettings(): { settings: ComputerUseSettings } {
  const root = globalProviderRoot().root
  if (!root) return { settings: { enabled: false } }
  try {
    const parsed = computerUseSettingsSchema.safeParse(
      JSON.parse(readFileSync(settingsFile({ root }), 'utf8')),
    )
    if (parsed.success) return { settings: parsed.data }
  } catch {
    /* A missing or unreadable file means computer use is off. */
  }
  return { settings: { enabled: false } }
}

export async function writeComputerUseSettings(props: {
  settings: ComputerUseSettings
}): Promise<{ settings: ComputerUseSettings }> {
  const settings = computerUseSettingsSchema.parse(props.settings)
  const root = globalProviderRoot().root
  if (!root) throw new Error('Computer use is available in the desktop app.')
  await mkdir(projectDataDirectory({ root: root }), { recursive: true, mode: 0o700 })
  const file = settingsFile({ root })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
  await chmod(temporary, 0o600)
  await rename(temporary, file)
  return { settings }
}

export function readComputerUseStatus(props: { home: string }): {
  status: ComputerUseStatus
} {
  return {
    status: {
      available: Boolean(globalProviderRoot().root),
      installed: Boolean(computerUseExecutable({ home: props.home }).executable),
      enabled: readComputerUseSettings().settings.enabled,
    },
  }
}
