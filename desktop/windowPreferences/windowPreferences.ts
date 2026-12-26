import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type SavedWindowBounds = {
  x: number
  y: number
  width: number
  height: number
  maximized?: boolean
}

/** The window size the person last gave Chat View. */
export type SavedChatViewSize = {
  width: number
  height: number
}

export type SavedMacSpace = {
  uuid: string
  id?: number
}

/**
 * A project window's saved state: Pin to Top, Chat View and its window size,
 * hidden panel tabs, screen position/size, and macOS desktop (Space).
 */
export type ProjectWindowPreferences = {
  alwaysOnTop: boolean
  chatView: boolean
  hiddenPanels: string[]
  bounds?: SavedWindowBounds
  chatViewSize?: SavedChatViewSize
  macSpace?: SavedMacSpace
}

type StoredPreferences = {
  /** The app-wide pin from before it was saved per project: a fallback only. */
  alwaysOnTop: boolean
  projects: Record<string, Partial<ProjectWindowPreferences>>
}

const fileName = 'window-preferences.json'

/** Preference key for the Projects (homepage) window's saved position and Space. */
export const PROJECTS_WINDOW_PREFERENCES_KEY = '__projects_home__'

/** Resolves the preferences key for a project window or the Projects homepage window. */
export function windowPreferencesKey(props: {
  directory: string
  projectsScreen: boolean
}): { key: string } {
  return {
    key: props.projectsScreen ? PROJECTS_WINDOW_PREFERENCES_KEY : props.directory,
  }
}

function parseSavedBounds(props: { value: unknown }): { bounds?: SavedWindowBounds } {
  if (!props.value || typeof props.value !== 'object') return {}
  const candidate = props.value as {
    x?: unknown
    y?: unknown
    width?: unknown
    height?: unknown
    maximized?: unknown
  }
  if (
    typeof candidate.x !== 'number' ||
    typeof candidate.y !== 'number' ||
    typeof candidate.width !== 'number' ||
    typeof candidate.height !== 'number' ||
    !Number.isFinite(candidate.x) ||
    !Number.isFinite(candidate.y) ||
    !Number.isFinite(candidate.width) ||
    !Number.isFinite(candidate.height) ||
    candidate.width < 200 ||
    candidate.height < 200
  ) {
    return {}
  }
  return {
    bounds: {
      x: Math.round(candidate.x),
      y: Math.round(candidate.y),
      width: Math.round(candidate.width),
      height: Math.round(candidate.height),
      ...(typeof candidate.maximized === 'boolean'
        ? { maximized: candidate.maximized }
        : {}),
    },
  }
}

function parseChatViewSize(props: { value: unknown }): {
  chatViewSize?: SavedChatViewSize
} {
  if (!props.value || typeof props.value !== 'object') return {}
  const candidate = props.value as { width?: unknown; height?: unknown }
  if (
    typeof candidate.width !== 'number' ||
    typeof candidate.height !== 'number' ||
    !Number.isFinite(candidate.width) ||
    !Number.isFinite(candidate.height) ||
    candidate.width < 200 ||
    candidate.height < 200
  ) {
    return {}
  }
  return {
    chatViewSize: {
      width: Math.round(candidate.width),
      height: Math.round(candidate.height),
    },
  }
}

function parseSavedMacSpace(props: { value: unknown }): { macSpace?: SavedMacSpace } {
  if (!props.value || typeof props.value !== 'object') return {}
  const candidate = props.value as { uuid?: unknown; id?: unknown }
  if (typeof candidate.uuid !== 'string' || !candidate.uuid.trim()) return {}
  const id =
    typeof candidate.id === 'number' && Number.isInteger(candidate.id) && candidate.id > 0
      ? candidate.id
      : undefined
  return {
    macSpace: {
      uuid: candidate.uuid.trim(),
      ...(id !== undefined ? { id } : {}),
    },
  }
}

function readStored(props: { directory: string }): StoredPreferences {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(props.directory, fileName), 'utf8'),
    )
    if (!value || typeof value !== 'object') return { alwaysOnTop: false, projects: {} }
    const record = value as { alwaysOnTop?: unknown; projects?: unknown }
    const projects: StoredPreferences['projects'] = {}
    if (record.projects && typeof record.projects === 'object') {
      Object.entries(record.projects).forEach(([project, entry]) => {
        if (!entry || typeof entry !== 'object') return
        const flags = entry as {
          alwaysOnTop?: unknown
          chatView?: unknown
          /** Chat View's name in files saved before it was renamed. */
          composerView?: unknown
          hiddenPanels?: unknown
          bounds?: unknown
          chatViewSize?: unknown
          macSpace?: unknown
        }
        const { bounds } = parseSavedBounds({ value: flags.bounds })
        const { macSpace } = parseSavedMacSpace({ value: flags.macSpace })
        const { chatViewSize } = parseChatViewSize({ value: flags.chatViewSize })
        projects[project] = {
          ...(typeof flags.alwaysOnTop === 'boolean'
            ? { alwaysOnTop: flags.alwaysOnTop }
            : {}),
          ...(typeof flags.chatView === 'boolean'
            ? { chatView: flags.chatView }
            : typeof flags.composerView === 'boolean'
              ? { chatView: flags.composerView }
              : {}),
          ...(Array.isArray(flags.hiddenPanels)
            ? {
                hiddenPanels: flags.hiddenPanels.filter(
                  (id): id is string => typeof id === 'string',
                ),
              }
            : {}),
          ...(bounds ? { bounds } : {}),
          ...(chatViewSize ? { chatViewSize } : {}),
          ...(macSpace ? { macSpace } : {}),
        }
      })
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
    chatView: entry.chatView ?? false,
    hiddenPanels: entry.hiddenPanels ?? [],
    ...(entry.bounds ? { bounds: entry.bounds } : {}),
    ...(entry.chatViewSize ? { chatViewSize: entry.chatViewSize } : {}),
    ...(entry.macSpace ? { macSpace: entry.macSpace } : {}),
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
