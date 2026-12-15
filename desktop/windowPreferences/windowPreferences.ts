import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** A project window's saved state: Pin to Top, Composer View and hidden panel tabs. */
export type ProjectWindowPreferences = {
  alwaysOnTop: boolean
  composerView: boolean
  hiddenPanels: string[]
}

type StoredPreferences = {
  /** The app-wide pin from before it was saved per project: a fallback only. */
  alwaysOnTop: boolean
  projects: Record<string, Partial<ProjectWindowPreferences>>
}

const fileName = 'window-preferences.json'

function readStored(props: { directory: string }): StoredPreferences {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(props.directory, fileName), 'utf8'),
    )
    if (!value || typeof value !== 'object') return { alwaysOnTop: false, projects: {} }
    const record = value as { alwaysOnTop?: unknown; projects?: unknown }
    const projects: StoredPreferences['projects'] = {}
    if (record.projects && typeof record.projects === 'object') {
      for (const [project, entry] of Object.entries(record.projects)) {
        if (!entry || typeof entry !== 'object') continue
        const flags = entry as {
          alwaysOnTop?: unknown
          composerView?: unknown
          hiddenPanels?: unknown
        }
        projects[project] = {
          ...(typeof flags.alwaysOnTop === 'boolean'
            ? { alwaysOnTop: flags.alwaysOnTop }
            : {}),
          ...(typeof flags.composerView === 'boolean'
            ? { composerView: flags.composerView }
            : {}),
          ...(Array.isArray(flags.hiddenPanels)
            ? {
                hiddenPanels: flags.hiddenPanels.filter(
                  (id): id is string => typeof id === 'string',
                ),
              }
            : {}),
        }
      }
    }
    return { alwaysOnTop: record.alwaysOnTop === true, projects }
  } catch {
    return { alwaysOnTop: false, projects: {} }
  }
}

/** The saved state of a project's window; a project never saved uses the old app-wide pin. */
export function readProjectWindowPreferences(props: {
  directory: string
  project: string
}): ProjectWindowPreferences {
  const stored = readStored({ directory: props.directory })
  const entry = stored.projects[props.project] ?? {}
  return {
    alwaysOnTop: entry.alwaysOnTop ?? stored.alwaysOnTop,
    composerView: entry.composerView ?? false,
    hiddenPanels: entry.hiddenPanels ?? [],
  }
}

/** Saves the given flags for one project and keeps every other project's. */
export function writeProjectWindowPreferences(props: {
  directory: string
  project: string
  preferences: Partial<ProjectWindowPreferences>
}): { saved: true } {
  const stored = readStored({ directory: props.directory })
  stored.projects[props.project] = {
    ...stored.projects[props.project],
    ...props.preferences,
  }
  const target = join(props.directory, fileName)
  const temporary = join(props.directory, `.window-preferences-${randomUUID()}.tmp`)
  try {
    writeFileSync(temporary, JSON.stringify(stored), {
      encoding: 'utf8',
      mode: 0o600,
    })
    renameSync(temporary, target)
    return { saved: true }
  } finally {
    rmSync(temporary, { force: true })
  }
}
