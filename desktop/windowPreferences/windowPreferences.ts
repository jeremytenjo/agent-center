import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function readWindowPreferences(props: { directory: string }): {
  alwaysOnTop: boolean
} {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(props.directory, 'window-preferences.json'), 'utf8'),
    )
    return {
      alwaysOnTop:
        !!value &&
        typeof value === 'object' &&
        (value as { alwaysOnTop?: unknown }).alwaysOnTop === true,
    }
  } catch {
    return { alwaysOnTop: false }
  }
}

export function writeWindowPreferences(props: {
  directory: string
  alwaysOnTop: boolean
}): { saved: true } {
  const target = join(props.directory, 'window-preferences.json')
  const temporary = join(props.directory, `.window-preferences-${randomUUID()}.tmp`)
  try {
    writeFileSync(temporary, JSON.stringify({ alwaysOnTop: props.alwaysOnTop }), {
      encoding: 'utf8',
      mode: 0o600,
    })
    renameSync(temporary, target)
    return { saved: true }
  } finally {
    rmSync(temporary, { force: true })
  }
}
